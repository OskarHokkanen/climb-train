# Climb Train

A small offline training app (PWA) for climbing: fingerboard, strength, antagonist, core and flexibility work, plus follow-along YouTube workouts. Plain HTML/CSS/JavaScript with no build step and no dependencies.

## What's in it

- **Exercise library** (~28 starter exercises). Each one can have a replaceable image or GIF, a description, cues and a YouTube link (add `?t=90` to start at 1:30).
- **Three ways to track an exercise**
  - *Hang*: added/assisted weight, edge (mm), grip, one or two arms, reps × seconds (max hangs, repeaters, no-hang lifts)
  - *Weight × reps*: pull-ups, presses, wrist curls…
  - *Timed*: holds and stretches
- **Workouts**: an ordered list of exercises with sets/reps/rest, a follow-along video, or both.
- **Session runner**
  - Shows "last time" for each exercise.
  - Pre-fills the load you used last time.
  - Changing the weight on one set carries forward to the following sets.
  - Tick off sets as you go. Ticking a weight × reps set starts a rest timer.
  - For hangs and stretches, *Start timer* runs all remaining sets hands-free and logs each one as it completes.
- **Interval timer**: big countdown, beeps, voice cues ("Hang", "Rest"), keeps the screen awake. There's also a standalone timer with presets (7:3 repeaters, max hangs, EMOM).
- **Progress**
  - Charts per exercise:
    - Hangs: added load, % of bodyweight, total hang time. You can filter by edge, grip and arms so you compare like with like.
    - Weight × reps: top weight, estimated 1RM, best set, total reps.
    - Timed: longest hold, total time.
  - Sessions per week, full history, RPE and notes per session.
  - Bodyweight log (used for the % bodyweight numbers).
- **Backup**: export/import the whole app as a `.json` file, or export every set as a `.csv` for a spreadsheet.

## Put it on your iPhone (GitHub Pages, free)

1. Create a free account on github.com and make a **new public repository**, e.g. `climb-train`.
2. In the repo, choose **Add file → Upload files**. Upload the *contents* of this folder (`index.html`, `sw.js`, `manifest.webmanifest`, and the `css`, `js`, `icons` folders), not the folder itself. Commit.
3. Go to **Settings → Pages**. Under *Build and deployment*, pick **Deploy from a branch**, branch `main`, folder `/ (root)`, and save.
4. After a minute your app is live at `https://YOUR-USERNAME.github.io/climb-train/`.
5. Open that address **in Safari** on your iPhone. Tap **Share → Add to Home Screen**. From now on, open it from the home-screen icon. It runs full screen and works offline.

There's a quicker alternative with no account needed: drag the folder onto <https://app.netlify.com/drop>. You'll need a free account to keep the site permanently.

## Updating the app later

1. Edit the files.
2. **Change `VERSION` in `sw.js`** (e.g. `v1.0.1`).
3. Upload the files again.

Next time you open the app, it shows an "Update" button. Your data is not affected.

## Your data

- Everything is stored on the phone in the app's own storage (IndexedDB). Nothing is sent anywhere.
- Data belongs to the web address. If you move the app to a new address, **export a backup first and import it there**.
- **Export a backup now and then**: Settings → Export backup → *Save to Files*, e.g. to iCloud Drive. The Home screen reminds you if it's been more than two weeks.

## iPhone tips

- **No beeps?** The silent switch mutes web audio. Either flip it, or turn on *Settings → Play sounds in silent mode*. That option can pause music from other apps while the timer runs.
- The screen is kept awake during a session. On older iOS versions that don't support this for home-screen apps, set *Settings → Display & Brightness → Auto-Lock* to a longer time.
- Images you add are resized to about 900 px so storage stays small. Small animated GIFs are kept animated.

## Customizing the starter content

- The starter exercises and workouts live in `js/seed.js`. They're only used the first time the app starts, or when you use *Settings → Add missing starter exercises & workouts*.
- Categories (with colors) are defined at the top of the same file.
- Colors and styling live in `css/styles.css`. Change `--accent` for a different highlight color.

## Files

```
index.html            app shell
manifest.webmanifest  install info (name, icons, colors)
sw.js                 offline caching
css/styles.css
js/app.js             screens and logic
js/store.js           saving/loading (IndexedDB)
js/seed.js            starter exercises & workouts
js/timer.js           interval timer, beeps, voice, wake lock
js/chart.js           progress charts
js/util.js            helpers (YouTube links, image resizing, file export)
icons/
```
