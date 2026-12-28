# Tempo

Everything for the Tempo app lives in this folder.
Your tasks and notes do not. They are stored inside the app, so nothing here can change them.

## Commands

Paste one into Terminal.

Update (rebuild Tempo from `app-source` and put it in Applications, about 1-3 minutes):

    bash ~/Documents/Tempo/update-tempo.command

Undo Stage 2 (put the code back to 19 Dec 2026, then rebuild):

    bash ~/Documents/Tempo/undo-stage2.command

Put Stage 2 back after an undo (then rebuild):

    bash ~/Documents/Tempo/install-stage2.command

Undo the new layout (put the older screens back, then rebuild):

    bash ~/Documents/Tempo/undo-new-layout.command

All four close Tempo, replace the app in Applications, and reopen it.
The two undo commands overwrite the code in `app-source`.

## Folders

| Folder | What is in it |
|---|---|
| `app-source` | The app's current code. The update command builds from here. |
| `updates` | Every code update so far (`.tgz`). `install-stage2` reads these, so keep them. |
| `backups` | Older copies of the code, the original zips, and a data export from 2 Nov 2026. `undo-stage2` reads `src_zip.backup-2026-12-19-stage2`, so keep it. |
| `plans` | The schedule prompt and the script that adds a plan to a Tempo export. |
| `maps` | Pages showing how Tempo is structured. Open them in a browser. |
| `images` | Logo and icons. |

Keep the `.command` files at the top of this folder. They find the other folders from their own location.

## Adding a plan

1. In Tempo: Data Backup > Export. Save the file in Downloads.
2. Run `python3 ~/Documents/Tempo/plans/plan-import/add_plan_to_tempo.py`
3. In Tempo: Data Backup > Merge import, then pick the `tempo-with-plan-...json` file in Downloads.
