#!/usr/bin/env python3
"""
Adds the Website, BIDA (to 29 Dec) and Job Seek plan to a Tempo backup.

How to use:
  1. In Tempo: Data Backup > Export. Save the file in ~/Downloads.
  2. Terminal:  python3 ~/Documents/Tempo/plans/plan-import/add_plan_to_tempo.py
  3. In Tempo: Data Backup > Merge import > pick tempo-with-plan-YYYY-MM-DD.json

Your export is never changed. Re-running is safe: tasks already added are skipped.
"""
import glob, json, os, re, sys, uuid
from datetime import datetime, timezone

DOWNLOADS = os.path.expanduser("~/Downloads")
NOW = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
TAG = "plan-2026-12-16"

# ---------------------------------------------------------------- helpers
def find_export():
    if len(sys.argv) > 1:
        return sys.argv[1]
    files = [f for f in glob.glob(os.path.join(DOWNLOADS, "tempo-backup-*.json"))]
    if not files:
        sys.exit("No tempo-backup-*.json in ~/Downloads. Export from Tempo first (Data Backup > Export).")
    return max(files, key=os.path.getmtime)

def find_cat(cats, *names):
    for c in cats:
        if c.get("name", "").strip().lower() in [n.lower() for n in names] or c.get("type", "").lower() in [n.lower() for n in names]:
            return c
    return None

def ensure_cat(cats, name, color, icon):
    c = find_cat(cats, name)
    if c:
        return c, False
    c = {"id": "cat_" + re.sub(r"\W+", "_", name.upper()), "userId": "local", "name": name, "type": "custom",
         "color": color, "icon": icon, "monthlyTaskGoal": 20, "createdAt": NOW, "updatedAt": NOW}
    cats.append(c)
    return c, True

def make_task(key, cat_id, title, date, time, minutes, energy, priority="medium", deps=(), desc="", link=None, locked=False):
    t = {"id": f"task_{TAG}_{key}", "userId": "local", "categoryId": cat_id, "title": title,
         "description": desc, "itemType": "reminder", "status": "todo", "priority": priority,
         "dueDate": date, "dueTime": time, "duration": minutes, "scheduledStart": f"{date}T{time}",
         "dependencies": [f"task_{TAG}_{d}" for d in deps], "energyType": energy, "frequency": "once",
         "completed": False, "reminderEnabled": True, "currentValue": 0, "streakCount": 0, "bestStreak": 0,
         "createdAt": NOW, "updatedAt": NOW}
    if link: t["link"] = link
    if locked: t["locked"] = True
    return t

def note(key, title, html):
    return {"id": f"n_{TAG}_{key}", "title": title, "html": html, "updatedAt": NOW}

def add_page(pages, cat, notes, checklist=()):
    pid = f"cat:{cat['id']}"
    page = next((p for p in pages if p.get("id") == pid), None)
    if not page:
        page = {"id": pid, "categoryId": cat["id"], "title": cat["name"], "icon": "", "checklist": [],
                "docs": [], "notes": [], "createdAt": NOW, "updatedAt": NOW}
        pages.append(page)
    have = {n.get("id") for n in page["notes"]}
    page["notes"] += [n for n in notes if n["id"] not in have]
    have = {c.get("id") for c in page["checklist"]}
    page["checklist"] += [c for c in checklist if c["id"] not in have]
    page["updatedAt"] = NOW

# ---------------------------------------------------------------- load
src = find_export()
backup = json.load(open(src, encoding="utf-8"))
data = backup.get("data", backup)
cats, tasks = data["categories"], data["tasks"]
pages = data.setdefault("projectPages", [])
existing_ids = {t["id"] for t in tasks}
new_tasks = []
def add(t):
    if t["id"] not in existing_ids:
        new_tasks.append(t)

bida = find_cat(cats, "BIDA")
if not bida:
    sys.exit("No BIDA project found in the export. Stopping so nothing is guessed.")
web, web_new = ensure_cat(cats, "Website", "#A78BFA", "🌐")
job, job_new = ensure_cat(cats, "Job Seek", "#34D399", "💼")

# ---------------------------------------------------------------- BIDA: schedule open modules 17-29 Dec
BIDA_DAYS = ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22",
             "2026-12-23", "2026-12-27", "2026-12-28", "2026-12-29"]   # 24-26 Dec kept free
slots = []
for d in BIDA_DAYS:
    if d != "2026-12-23":           # Agentur fur Arbeit meeting in the morning
        slots.append((d, "09:30"))
    slots.append((d, "13:30"))
exam_slot = slots.pop()             # 29 Dec 13:30 is kept for the final exam

def num(t):
    m = re.match(r"\s*(\d+)", t["title"])
    return int(m.group(1)) if m else 999
open_bida = sorted([t for t in tasks if t.get("categoryId") == bida["id"] and t.get("status") != "completed"
                    and not t.get("completed") and not t["id"].startswith(f"task_{TAG}")], key=lambda t: (num(t), t.get("order", 0)))
weights = [2 if "case study" in t["title"].lower() else 1 for t in open_bida]
if sum(weights) > len(slots):
    weights = [1] * len(open_bida)
if len(open_bida) > len(slots):
    print(f"WARNING: {len(open_bida)} open BIDA tasks but only {len(slots)} blocks. The last ones share the final block.")

i, prev, bida_plan = 0, None, []
for t, w in zip(open_bida, weights):
    d, tm = slots[min(i, len(slots) - 1)]
    t.update({"dueDate": d, "dueTime": tm, "duration": 180, "scheduledStart": f"{d}T{tm}",
              "energyType": "deep", "updatedAt": NOW})
    t["dependencies"] = [prev] if prev else []
    prev = t["id"]
    bida_plan.append((d, tm, t["title"]))
    i += w
d, tm = exam_slot
exam = make_task("bida_exam", bida["id"], "BIDA final exam", d, tm, 180, "deep", "high",
                 desc="Last BIDA step. Everything before it is chained, so if a module slips, this shows it.")
if prev:
    exam["dependencies"] = [prev]
add(exam)
bida_plan.append((d, tm, "BIDA final exam"))

# ---------------------------------------------------------------- Website (roadmap: Quarto + GitHub Pages)
W = web["id"]
ROADMAP = "https://claude.ai/artifact/VV8WGokU92Miby5nf1fZBi"
for t in [
    make_task("web_repo",   W, "Website: install Quarto, create GitHub repo", "2026-12-21", "17:00", 60, "deep", link="https://quarto.org/docs/get-started/"),
    make_task("web_pages",  W, "Website: publish skeleton on GitHub Pages", "2026-12-22", "17:00", 45, "deep", deps=["web_repo"], link="https://quarto.org/docs/publishing/github-pages.html"),
    make_task("web_domain", W, "Website: buy domain and point it at GitHub Pages", "2026-12-22", "18:00", 20, "shallow", deps=["web_pages"]),
    make_task("web_about",  W, "Website: write About page (architect > PM > MBA > finance)", "2026-12-27", "17:00", 60, "deep", deps=["web_pages"]),
    make_task("web_cv",     W, "Website: CV page with EN + DE PDF downloads", "2026-12-28", "17:00", 45, "shallow", deps=["web_about"],
              desc="Use the task list from your past roles (CV thread). Done when: site URL loads with About and CV."),
    make_task("web_a_readme", W, "Project A (tariff analyser): write README first", "2026-12-30", "10:00", 45, "deep", deps=["bida_exam"],
              desc="Problem, data source (SMARD), expected output: 'switching saves/costs EUR X per year'."),
    make_task("web_a_pull", W, "Project A: pull SMARD day-ahead prices into SQLite", "2026-12-30", "11:00", 150, "deep", deps=["web_a_readme"],
              link="https://smard.de/en/downloadcenter/download-market-data"),
    make_task("web_a_nb",   W, "Project A: first notebook, 3 charts", "2027-01-02", "10:00", 180, "deep", deps=["web_a_pull"],
              desc="Price by hour, negative-price hours, solar/wind share vs price."),
    make_task("web_a_cost", W, "Project A: fixed vs dynamic tariff cost over 12 months", "2027-01-03", "10:00", 150, "deep", deps=["web_a_nb"]),
]:
    add(t)

# ---------------------------------------------------------------- Job Seek
J = job["id"]
BRIEF = "https://claude.ai/artifact/M3ggeoxwvNxMcS7EHbiZy8"
for t in [
    make_task("job_zeugnis", J, "Ask employer for Arbeitszeugnis", "2026-12-17", "09:00", 20, "shallow", "high",
              desc="Ask for a qualified Arbeitszeugnis. Attach the list of tasks from your past roles."),
    make_task("job_cert",    J, "Find German certificate + request ESMT part-time letter", "2026-12-17", "17:00", 30, "shallow", "high", link=BRIEF),
    make_task("job_courses", J, "Look up 3 courses on mein NOW: course numbers + start dates", "2026-12-18", "17:00", 60, "shallow", "high",
              link="https://mein-now.de/"),
    make_task("job_ads",     J, "Print 8-10 English-language job ads", "2026-12-19", "17:00", 45, "shallow", "medium",
              desc="Evidence that your target roles run in English (BAMF course waiver)."),
    make_task("job_motiv",   J, "Write one-page motivation statement in German", "2026-12-20", "17:00", 90, "deep", "high", link=BRIEF),
    make_task("job_folder",  J, "Put the folder together and rehearse the script", "2026-12-22", "18:30", 60, "light", "high",
              deps=["job_cert", "job_courses", "job_ads", "job_motiv"], link=BRIEF),
    make_task("job_meeting", J, "Agentur fur Arbeit meeting", "2026-12-23", "10:00", 60, "light", "high", deps=["job_folder"], locked=True,
              desc="CHECK THE TIME in your invitation and fix it here if it is not 10:00.", link=BRIEF),
    make_task("job_outcome", J, "Log meeting outcome (if refused: request written decision)", "2026-12-24", "10:00", 20, "shallow", "high", deps=["job_meeting"],
              desc="If the waiver or course is refused, ask for the written decision (Bescheid). The appeal deadline is one month from it."),
]:
    add(t)

# ---------------------------------------------------------------- Notes (project pages)
rows = "".join(f"<tr><td>{d}</td><td>{tm}</td><td>{ti}</td></tr>" for d, tm, ti in bida_plan)
add_page(pages, bida, [note("bida_sched", "BIDA schedule to 29 Dec",
    "<p>Two 3-hour deep-work blocks a day. 24-26 Dec kept free. 23 Dec morning is the Agentur fur Arbeit meeting. "
    "Case studies get two blocks: the block after one is kept free to finish it. Spare blocks at the end are buffer.</p>"
    f"<table><tr><th>Date</th><th>Start</th><th>Module</th></tr>{rows}</table>")])
add_page(pages, web, [note("web_roadmap", "Roadmap summary",
    "<p><b>Positioning:</b> Architect and project manager turned finance analyst who builds his own tools. "
    "Target: infra / energy / real-asset analyst roles, start Feb-Apr 2027.</p>"
    "<p><b>Stack:</b> Quarto on GitHub Pages, one public repo per project, Tableau Public embeds, custom domain, GoatCounter, CV in EN + DE.</p>"
    "<p><b>Pages:</b> Home, Projects, About, CV, Contact.</p>"
    "<p><b>Existing projects:</b> Tempo (flagship, when code is final), BIDA dashboard, real-asset PM case study, ESMT entrepreneurship deliverable (if shareable).</p>"
    "<p><b>New projects:</b> A. Dynamic electricity tariff analyser (SMARD). B. Job-search radar (BA Jobsuche API). C. Runway model (stretch, fictional numbers).</p>"
    "<p><b>Milestones:</b> 27 Dec site live with About + CV. 3 Jan Project A data + 3 charts. 10 Jan Project A page live. "
    "17 Jan 3 project pages live. 24 Jan site in CV + LinkedIn.</p>"
    f'<p>Full roadmap: <a href="{ROADMAP}">{ROADMAP}</a></p>')],
    [{"id": f"c_{TAG}_{k}", "text": txt, "done": False} for k, txt in [
        ("m1", "27 Dec: site URL loads with About and CV"), ("m2", "3 Jan: Project A prices in SQLite, 3 charts"),
        ("m3", "10 Jan: Project A page live, B pulling data daily"), ("m4", "17 Jan: 3 project pages live"),
        ("m5", "24 Jan: site linked in CV and LinkedIn")]])
add_page(pages, job, [note("job_afa", "Agentur fur Arbeit, 23 Dec",
    "<p>Goals: (1) agree on AZAV-certified courses for a Bildungsgutschein, (2) get the BAMF Berufssprachkurs waived.</p>"
    "<p>Bring: German certificate, ESMT part-time letter, 3 mein NOW courses (numbers + start dates), 8-10 English job ads, German motivation statement, CV.</p>"
    "<p>If refused: request the written decision. Appeal deadline is one month.</p>"
    f'<p>Meeting brief: <a href="{BRIEF}">{BRIEF}</a></p>')])

# ---------------------------------------------------------------- write
max_order = max([t.get("order", 0) or 0 for t in tasks] + [0])
for k, t in enumerate(new_tasks):
    t["order"] = max_order + 1 + k
tasks.extend(new_tasks)
backup["exportedAt"] = NOW
out = os.path.join(DOWNLOADS, f"tempo-with-plan-{datetime.now().strftime('%Y-%m-%d')}.json")
json.dump(backup, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

print(f"Read:    {src}")
print(f"Wrote:   {out}")
print(f"Projects created: {', '.join(n for n, f in [('Website', web_new), ('Job Seek', job_new)] if f) or 'none (already existed)'}")
print(f"BIDA modules scheduled: {len(open_bida)}  |  new tasks added: {len(new_tasks)}")
for d, tm, ti in bida_plan:
    print(f"   {d} {tm}  {ti}")
print("\nNext: Tempo > Data Backup > Merge import > pick the file above. Your export stays as your undo.")
