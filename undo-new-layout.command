#!/bin/bash
# Puts Tempo's code back to how it was before the new layout, then rebuilds the app.
# Your tasks and notes are not touched.
ROOT="$(cd "$(dirname "$0")" && pwd)"   # the folder this file is in
SRC="$ROOT/app-source"
cd "$SRC" || { echo "Can't find $SRC"; exit 1; }
[ -f src/App.tsx.before-redesign ] || { echo "No backup file found. Nothing changed."; exit 1; }
cp src/App.tsx.before-redesign src/App.tsx
cp src/components/Header.tsx.before-redesign src/components/Header.tsx
cp src/components/AgentView.tsx.before-redesign src/components/AgentView.tsx
cp src/components/MoodScale.tsx.before-redesign src/components/MoodScale.tsx
cp src/components/TaskModal.tsx.before-redesign src/components/TaskModal.tsx
cp src/components/CategoryModal.tsx.before-redesign src/components/CategoryModal.tsx
cp src/components/WellbeingView.tsx.before-redesign src/components/WellbeingView.tsx
cp src/components/PomodoroTimer.tsx.before-redesign src/components/PomodoroTimer.tsx
cp src/components/SettingsModal.tsx.before-redesign src/components/SettingsModal.tsx
cp src/components/DataBackupModal.tsx.before-redesign src/components/DataBackupModal.tsx
cp src/components/MacInstallModal.tsx.before-redesign src/components/MacInstallModal.tsx
cp src/components/BurnsChecklistModal.tsx.before-redesign src/components/BurnsChecklistModal.tsx
cp src/components/CognitiveDistortionLegendModal.tsx.before-redesign src/components/CognitiveDistortionLegendModal.tsx
cp src/components/ItemTypesGuideModal.tsx.before-redesign src/components/ItemTypesGuideModal.tsx
cp src/components/LogProgressModal.tsx.before-redesign src/components/LogProgressModal.tsx
cp src/components/MentalCheckInModal.tsx.before-redesign src/components/MentalCheckInModal.tsx
cp src/components/NotificationCenterModal.tsx.before-redesign src/components/NotificationCenterModal.tsx
mv src/ui2 "$ROOT/backups/ui2-removed-$(date +%H%M%S)"
echo "Old layout code restored. Now rebuilding..."
bash "$ROOT/update-tempo.command"
