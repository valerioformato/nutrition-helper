import { useState } from "react";
import { ExportDialog } from "./components/ExportDialog";
import { DailyView } from "./views/DailyView";
import { TemplatesView } from "./views/TemplatesView";
import { WeeklyView } from "./views/WeeklyView";

type View = "daily" | "weekly" | "templates";

function App() {
  const [currentView, setCurrentView] = useState<View>("daily");
  const [exportOpen, setExportOpen] = useState(false);

  return (
    <div>
      {/* Temporary Navigation - Will be replaced with proper routing in Task 7 */}
      <nav className="bg-gray-800 text-white p-4">
        <div className="max-w-7xl mx-auto flex gap-4">
          <button
            onClick={() => setCurrentView("daily")}
            className={`px-4 py-2 rounded-md transition-colors ${
              currentView === "daily"
                ? "bg-blue-600"
                : "bg-gray-700 hover:bg-gray-600"
            }`}
          >
            📅 Daily View
          </button>
          <button
            onClick={() => setCurrentView("weekly")}
            className={`px-4 py-2 rounded-md transition-colors ${
              currentView === "weekly"
                ? "bg-blue-600"
                : "bg-gray-700 hover:bg-gray-600"
            }`}
          >
            🗓️ Weekly View
          </button>
          <button
            onClick={() => setCurrentView("templates")}
            className={`px-4 py-2 rounded-md transition-colors ${
              currentView === "templates"
                ? "bg-blue-600"
                : "bg-gray-700 hover:bg-gray-600"
            }`}
          >
            📋 Templates Manager
          </button>
          <button
            onClick={() => setExportOpen(true)}
            className="ml-auto px-4 py-2 rounded-md bg-gray-700 hover:bg-gray-600 transition-colors"
          >
            ⬇️ Export
          </button>
        </div>
      </nav>

      <ExportDialog isOpen={exportOpen} onClose={() => setExportOpen(false)} />

      {/* View Content */}
      {currentView === "daily" && <DailyView />}
      {currentView === "weekly" && <WeeklyView />}
      {currentView === "templates" && <TemplatesView />}
    </div>
  );
}

export default App;

