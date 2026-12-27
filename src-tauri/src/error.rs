// Error types for IPC communication
// Custom error types that can be serialized across the Tauri IPC boundary

use serde::{Deserialize, Serialize};

/// Result type alias for Tauri commands
pub type ApiResult<T> = Result<T, ApiError>;

/// Main error type for API responses
/// All variants can be serialized and sent to the frontend
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "message")]
pub enum ApiError {
    /// Database operation failed
    DatabaseError(String),

    /// Resource not found (404)
    NotFound(String),

    /// Validation error (400)
    ValidationError(String),

    /// Business logic validation failed (from ValidationService)
    BusinessValidationError(crate::services::ValidationError),

    /// Duplicate resource (409)
    Conflict(String),

    /// Foreign key constraint violation
    ForeignKeyViolation(String),

    /// Internal server error (500)
    InternalError(String),
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::DatabaseError(msg) => write!(f, "Database error: {}", msg),
            ApiError::NotFound(msg) => write!(f, "Not found: {}", msg),
            ApiError::ValidationError(msg) => write!(f, "Validation error: {}", msg),
            ApiError::BusinessValidationError(err) => {
                write!(f, "Business validation error: {}", err)
            }
            ApiError::Conflict(msg) => write!(f, "Conflict: {}", msg),
            ApiError::ForeignKeyViolation(msg) => write!(f, "Foreign key violation: {}", msg),
            ApiError::InternalError(msg) => write!(f, "Internal error: {}", msg),
        }
    }
}

impl std::error::Error for ApiError {}

/// Convert sqlx errors to ApiError
impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        match err {
            sqlx::Error::RowNotFound => ApiError::NotFound("Resource not found".to_string()),
            sqlx::Error::Database(db_err) => {
                // Check for specific database errors
                let error_code = db_err.code().map(|c| c.to_string());
                let error_message = db_err.message().to_string();

                // SQLite constraint errors
                if let Some(code) = error_code {
                    match code.as_str() {
                        // UNIQUE constraint failed
                        "1555" | "2067" => {
                            return ApiError::Conflict(format!(
                                "Resource already exists: {}",
                                error_message
                            ));
                        }
                        // FOREIGN KEY constraint failed
                        "787" | "1811" => {
                            return ApiError::ForeignKeyViolation(format!(
                                "Referenced resource not found: {}",
                                error_message
                            ));
                        }
                        _ => {}
                    }
                }

                // Check error message for constraint violations
                if error_message.contains("UNIQUE constraint") {
                    ApiError::Conflict(format!("Resource already exists: {}", error_message))
                } else if error_message.contains("FOREIGN KEY constraint") {
                    ApiError::ForeignKeyViolation(format!(
                        "Referenced resource not found: {}",
                        error_message
                    ))
                } else {
                    ApiError::DatabaseError(error_message)
                }
            }
            _ => ApiError::DatabaseError(err.to_string()),
        }
    }
}

/// Convert ValidationError to ApiError
impl From<crate::services::ValidationError> for ApiError {
    fn from(err: crate::services::ValidationError) -> Self {
        ApiError::BusinessValidationError(err)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_api_error_display() {
        let errors = vec![
            (
                ApiError::DatabaseError("Connection failed".to_string()),
                "Database error: Connection failed",
            ),
            (
                ApiError::NotFound("Meal not found".to_string()),
                "Not found: Meal not found",
            ),
            (
                ApiError::ValidationError("Invalid portion size".to_string()),
                "Validation error: Invalid portion size",
            ),
            (
                ApiError::Conflict("Tag already exists".to_string()),
                "Conflict: Tag already exists",
            ),
            (
                ApiError::ForeignKeyViolation("Template not found".to_string()),
                "Foreign key violation: Template not found",
            ),
            (
                ApiError::InternalError("Unexpected error".to_string()),
                "Internal error: Unexpected error",
            ),
        ];

        for (error, expected) in errors {
            assert_eq!(error.to_string(), expected);
        }
    }

    #[test]
    fn test_api_error_serialization() {
        let error = ApiError::ValidationError("Invalid input".to_string());
        let json = serde_json::to_string(&error).unwrap();
        assert!(json.contains("ValidationError"));
        assert!(json.contains("Invalid input"));

        let deserialized: ApiError = serde_json::from_str(&json).unwrap();
        match deserialized {
            ApiError::ValidationError(msg) => assert_eq!(msg, "Invalid input"),
            _ => panic!("Expected ValidationError"),
        }
    }

    #[test]
    fn test_sqlx_error_conversion() {
        // Test RowNotFound conversion
        let sqlx_err = sqlx::Error::RowNotFound;
        let api_err: ApiError = sqlx_err.into();
        match api_err {
            ApiError::NotFound(_) => {}
            _ => panic!("Expected NotFound error"),
        }
    }

    #[test]
    fn test_business_validation_error_display() {
        use crate::services::ValidationError;

        let val_err = ValidationError::WeeklyLimitExceeded {
            item_name: "Pasta".to_string(),
            limit: 2,
            current_usage: 3,
        };
        let api_err = ApiError::BusinessValidationError(val_err);
        let display = format!("{}", api_err);
        assert!(display.contains("Business validation error"));
        assert!(display.contains("Weekly limit exceeded"));
    }

    #[test]
    fn test_business_validation_error_conversion() {
        use crate::models::SlotType;
        use crate::services::ValidationError;

        let val_err = ValidationError::IncompatibleSlot {
            option_name: "Pizza".to_string(),
            slot: SlotType::Breakfast,
            compatible_slots: vec![SlotType::Lunch],
        };

        let api_err: ApiError = val_err.into();
        match api_err {
            ApiError::BusinessValidationError(_) => {}
            _ => panic!("Expected BusinessValidationError"),
        }
    }

    // --- From<sqlx::Error> database-error classification ---
    //
    // Mock sqlx DatabaseError so the code-based and message-based constraint
    // detection in `From<sqlx::Error>` can be tested without provoking real
    // constraint violations against a live database.

    #[derive(Debug)]
    struct MockDbError {
        code: Option<String>,
        message: String,
    }

    impl std::fmt::Display for MockDbError {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            write!(f, "{}", self.message)
        }
    }

    impl std::error::Error for MockDbError {}

    impl sqlx::error::DatabaseError for MockDbError {
        fn message(&self) -> &str {
            &self.message
        }

        fn code(&self) -> Option<std::borrow::Cow<'_, str>> {
            self.code.as_deref().map(std::borrow::Cow::Borrowed)
        }

        fn as_error(&self) -> &(dyn std::error::Error + Send + Sync + 'static) {
            self
        }

        fn as_error_mut(&mut self) -> &mut (dyn std::error::Error + Send + Sync + 'static) {
            self
        }

        fn into_error(self: Box<Self>) -> Box<dyn std::error::Error + Send + Sync + 'static> {
            self
        }

        fn kind(&self) -> sqlx::error::ErrorKind {
            sqlx::error::ErrorKind::Other
        }
    }

    fn sqlx_database_error(code: Option<&str>, message: &str) -> sqlx::Error {
        sqlx::Error::Database(Box::new(MockDbError {
            code: code.map(|c| c.to_string()),
            message: message.to_string(),
        }))
    }

    #[test]
    fn test_sqlx_database_error_code_based_conversion() {
        // UNIQUE constraint error codes → Conflict
        for code in ["1555", "2067"] {
            let err: ApiError = sqlx_database_error(Some(code), "some constraint").into();
            match err {
                ApiError::Conflict(msg) => {
                    assert!(msg.contains("Resource already exists"));
                    assert!(msg.contains("some constraint"));
                }
                _ => panic!("Expected Conflict for code {code}"),
            }
        }

        // FOREIGN KEY constraint error codes → ForeignKeyViolation
        for code in ["787", "1811"] {
            let err: ApiError = sqlx_database_error(Some(code), "some constraint").into();
            match err {
                ApiError::ForeignKeyViolation(msg) => {
                    assert!(msg.contains("Referenced resource not found"));
                }
                _ => panic!("Expected ForeignKeyViolation for code {code}"),
            }
        }

        // Unrecognized codes fall through to the generic database error path
        let err: ApiError = sqlx_database_error(Some("42000"), "syntax error").into();
        match err {
            ApiError::DatabaseError(msg) => assert_eq!(msg, "syntax error"),
            _ => panic!("Expected DatabaseError for unrecognized code"),
        }
    }

    #[test]
    fn test_sqlx_database_error_message_based_conversion() {
        // Without a usable error code, classification falls back to message text
        let err: ApiError =
            sqlx_database_error(None, "UNIQUE constraint failed: meal_slots.name").into();
        match err {
            ApiError::Conflict(msg) => assert!(msg.contains("Resource already exists")),
            _ => panic!("Expected Conflict for UNIQUE constraint message"),
        }

        let err: ApiError = sqlx_database_error(None, "FOREIGN KEY constraint failed").into();
        match err {
            ApiError::ForeignKeyViolation(msg) => {
                assert!(msg.contains("Referenced resource not found"))
            }
            _ => panic!("Expected ForeignKeyViolation for FK constraint message"),
        }

        let err: ApiError = sqlx_database_error(None, "no such table: meals").into();
        match err {
            ApiError::DatabaseError(msg) => assert_eq!(msg, "no such table: meals"),
            _ => panic!("Expected DatabaseError for unrecognized message"),
        }
    }

    #[test]
    fn test_sqlx_non_database_error_conversion() {
        // Non-database sqlx errors map to the generic DatabaseError variant
        let err: ApiError = sqlx::Error::Protocol("invalid message".to_string()).into();
        match err {
            ApiError::DatabaseError(msg) => assert!(msg.contains("invalid message")),
            _ => panic!("Expected DatabaseError"),
        }
    }
}
