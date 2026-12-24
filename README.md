# Lesson of the Day

A small static site that gives you a random topic to learn today.

- **Quick bite / Deep dive.** Quick topics fit into 5–15 minutes, deep ones need an evening or more.
- **Groups.** Productivity, Nutrition, Finance, History, Science, Psychology, VPN, General, Art and Technology & AI, plus **Random**, which draws from all groups. At least 20 quick and 20 deep topics per group; Technology & AI has 30 of each, and VPN has extra topics from the VPN engineer roadmap (476 in total).
- **Spin.** The page is a tear-off calendar with today's date. "Tear off a new topic" rips sheets off the pad one by one with a ticking sound, and the last one stays with a random topic from the chosen depth and group, with a short two-note signal. Choosing a depth or group never tears off a sheet by itself.
- **Mark as learned.** Learned topics stop coming up. You can restore them in the editor.
- **Timer and stopwatch.** Switch between a 4/10/15-minute countdown (chime at the end) and a stopwatch (short beep every full minute); both have pause and reset. A bar under the clock empties as the timer runs, and the tab title shows the running time.
- **Editor** ("Edit topics" link or `#edit`). Add, rename, mark/restore, permanently delete topics, filter and search. Export and import the whole list as JSON, or reset to the defaults.

Everything runs in the browser. Your edits and learned marks are saved in `localStorage`, so they stay on that device and browser. Use Export/Import to move them elsewhere or keep a backup.

## Project layout

```
index.html          page markup (main view + editor)
css/style.css       styles
js/app.js           UI: spinning, timer, editor, storage
js/store.js         pure data logic (tested)
data/topics.json    default topics
tests/              node:test unit tests
deploy/nginx.conf   example nginx config for a VPS
```

To change the **default** topics for everyone, edit `data/topics.json`. Each topic looks like:

```json
{ "id": "science-quick-01", "group": "science", "mode": "quick", "title": "Entropy" }
```

New default topics reach browsers that already have a saved list automatically on the next visit. Learned marks are kept, and topics you deleted stay deleted. When you import a file, that list becomes authoritative: default topics missing from it are treated as deleted.

## Run locally

The page loads `data/topics.json` with `fetch`, so open it through a web server, not as a file:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Tests (Node 20+):

```bash
npm test
```

## Deploy to GitHub Pages

The workflow in `.github/workflows/pages.yml` runs tests and publishes the site on every push to `main`.

One-time setup: in the repository go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**. After the next push to `main` the site is at `https://<user>.github.io/<repo>/`.

The same workflow also publishes two other designs, each from its own branch:

- "wheel", from `claude/wheel-design`, at `https://<user>.github.io/<repo>/wheel/`
- "drum", from `claude/project-thread-mczmzh`, at `https://<user>.github.io/<repo>/drum/`

After a push to one of those branches, run the workflow on `main` by hand (**Actions → Deploy to GitHub Pages → Run workflow**). All versions keep topics and learned marks in the same browser storage, so progress is shared between them.

## Deploy to your own VPS (nginx)

```bash
# on the server
sudo apt install -y nginx git
sudo git clone https://github.com/vitazineketo4/Lesson-of-the-day.git /var/www/lesson-of-the-day

sudo cp /var/www/lesson-of-the-day/deploy/nginx.conf /etc/nginx/sites-available/lesson-of-the-day
sudo nano /etc/nginx/sites-available/lesson-of-the-day      # set server_name
sudo ln -s /etc/nginx/sites-available/lesson-of-the-day /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# optional HTTPS
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

To update later: `cd /var/www/lesson-of-the-day && sudo git pull`. No build step or reload is needed.

The repo also contains `README.md`, `tests/` and other files that nginx will serve as plain files. That is harmless; if you prefer, copy only `index.html css js data` into the web root instead of cloning.
