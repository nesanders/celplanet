# Admin guide

How to set up and look after Cel Planet as its owner. To play it or work on the code, see the
[README](README.md).

The game is a static site: GitHub Pages serves it, and there is no server of its own. Only one part
needs an account elsewhere: **device sync** (optional sign-in with Google), which uses a Firebase
project. Without it the game works fully, and the sign-in isn't shown anywhere.

- [1. Hosting](#1-hosting)
- [2. HTTPS](#2-https)
- [3. Device sync (Firebase)](#3-device-sync-firebase)
- [4. Looking after sync](#4-looking-after-sync)
- [5. Preset maps](#5-preset-maps)
- [6. Troubleshooting](#6-troubleshooting)

## 1. Hosting

One time only: in the repository, **Settings → Pages → Build and deployment → Source: GitHub Actions**.

After that, every push to the default branch builds and publishes the site
(`.github/workflows/pages.yml`). Other branches only get a build check.

- **Skip a deploy**: put `[skip ci]` in the commit message.
- **Deploy again without a commit**: **Actions → Deploy to GitHub Pages → Run workflow**.
- **Undo a bad release**: revert the commit and push.

## 2. HTTPS

Installing the game as an app and playing offline both need `https://`. A browser also keeps separate
saves for the `http://` and `https://` addresses, so the game moves people from one to the other:
opening the `http://` address hands the progress saved there to the `https://` one and goes there.

That only works while the `http://` address still loads the game. So:

1. On each browser that was used at the `http://` address, open that address once.
2. Then turn on **Settings → Pages → Enforce HTTPS**. GitHub now redirects before the game loads, and
   progress left behind at `http://` can't be reached (unless you turn the setting off again).

Photos and field guide pictures aren't moved. To see the old ones, add `?stay=1` to the `http://`
address before step 2.

## 3. Device sync (Firebase)

About ten minutes, once. The free **Spark** plan is enough and needs no card. The console's wording
changes now and then, so names may differ a little.

### 3.1 Create the project

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and create a project, for
   example `cel-planet`.
2. Turn **off** Gemini and Google Analytics if they're offered. The game doesn't use them, and the
   [privacy page](public/privacy.html) doesn't mention them.

### 3.2 Turn on Google sign-in

1. Open **Security → Authentication** and click **Get started**.
2. In **Sign-in method**, choose **Google** and switch on **Enable**.
3. Set the public name to `Cel Planet`, choose a support email, and **Save**. Players may see both.
4. In **Settings → Authorized domains**, add the domain the game is served from, without `https://` or a
   path (for the live site, `nsanders.me`).

### 3.3 Create the database

1. Open **Databases & Storage → Firestore** and click **Create database**.
2. Standard edition, database ID `(default)`.
3. Choose a location near most players. **It can't be changed later.**
4. Choose **production mode**, which starts with everything locked.

### 3.4 Publish the access rules

The rules are what keep one player out of another's save. In Firestore's **Rules** tab, replace
everything with the contents of [`firebase/firestore.rules`](firebase/firestore.rules) and click
**Publish**.

Or from the command line:

```sh
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --config firebase/firebase.json --project YOUR_PROJECT_ID
```

Deploying the site does **not** publish the rules. **If that file changes, publish it again**: until you do,
whatever is new won't work (posting a photo hunt says "The cloud said no").

### 3.5 Connect the game

1. Click the gear → **Project settings → General → Your apps**, then the web icon `</>`.
2. Name it `Cel Planet`, leave Firebase Hosting unticked, and click **Register app**.
3. Copy four values from the `firebaseConfig` it shows into [`src/cloud/config.ts`](src/cloud/config.ts):

   ```ts
   export const CLOUD: CloudConfig | null = {
     apiKey: '…',
     authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
     projectId: 'YOUR_PROJECT_ID',
     appId: '…',
   };
   ```

4. Commit and push. When the deploy finishes, a small **sign in to sync** line appears on the globe
   screen, and **SYNC DEVICES** at the bottom of Settings.

These values are public by design and are safe to commit: they say which project to use, not who may
read it. **Never commit** a service account key (a JSON file with a `private_key`). The game doesn't need
one.

### 3.6 Check that it works

1. Sign in on one device from the globe screen. The line should change to **✓ synced**.
2. In the console, Firestore should have a `saves` collection with one document.
3. Earn some points, go back to the globe, then sign in on a second device. The points should be there.
4. Try it on an iPhone with the game added to the home screen. That's the likeliest place for the
   sign-in window to misbehave.
5. Use **Delete cloud save**. The document in Firestore and the user in Authentication should both go.

## 4. Looking after sync

**What's stored**

| Where | What |
|---|---|
| Authentication → Users | Each player's email, name, picture address, and when they last signed in |
| Firestore → `saves/{user id}` | `z`: the save, compressed; `v`: the format's version; `t`: when it was written |
| Firestore → `saves/{user id}/found` | Which photo hunts they've found |
| Firestore → `hunts/{user id}_{0-9}` | **Public.** Photo hunts: where the camera was, which way it faced, a clue and a made-up name, all as numbers |

A save includes the places a player has chosen to skate, so treat it as personal data. Other players
can't read any of it except the hunts, but anyone with access to the Firebase project can: keep that list short
(**Project settings → Users and permissions**).

**Usage and limits.** The free plan allows 50,000 reads and 20,000 writes a day and 1 GB of storage
([current limits](https://firebase.google.com/pricing)). A sync normally takes one read, and one write if
anything changed. It happens when the game opens, on returning to the globe, on pausing and when the game
is put away, with a minimum gap between them. If a limit is reached, sync waits and the game carries on
from the save in the browser. See Firestore's **Usage** tab.

**Photo hunts.** Any signed-in player can post up to ten; anyone can play them. The rules only let numbers in,
so there's no text or picture to moderate. To take one down, delete its document in `hunts`. Each skate asks once
for the hunts in its square (up to 24 reads, then kept four hours in that browser), and the globe screen for the
latest 12 (kept ten minutes), so hunts will be most of what counts toward the daily read limit.

**Someone asks for their data to be deleted.** They can do it themselves: Settings → SYNC DEVICES →
DELETE CLOUD SAVE. To do it for them:

1. In **Authentication → Users**, find their email and copy the **User UID**.
2. In **Firestore**, delete the document `saves/THAT_UID` (with its `found` list) and any in `hunts` that start with
   `THAT_UID_`.
3. Back in **Authentication**, delete the user.

Their devices keep their own copies, and one that signs in again would upload its copy again.

**Restrict the API key (optional).** In Google Cloud's **APIs & Services → Credentials**, open the browser
key Firebase made and limit it to the game's address and `YOUR_PROJECT_ID.firebaseapp.com/*`. Test sign-in
afterwards: leaving out the second one breaks it.

**Turn sync off.** Set `CLOUD` back to `null` in `src/cloud/config.ts` and push. The sign-in disappears and
everyone keeps the progress on their devices. The saves stay in Firebase until you delete them there.

**Move to another Firebase project.** Set the new one up as in section 3 and change the config. Players
sign in again, and their devices fill the new save. Points that two devices already shared aren't counted
twice.

**If you change what's kept.** Update [`public/privacy.html`](public/privacy.html) to match.

### Testing changes to sync

```sh
node tools/test_merge.ts     # combining saves: thousands of random three-device runs
```

To try the real thing without touching the live project, use Firebase's local emulators (they need a
recent Java; the tools say which version if yours is too old):

```sh
npx firebase-tools emulators:start --config firebase/firebase.json --project demo-cel
npm run dev
```

Then, in the browser console at the dev address, run `localStorage.setItem('cel.emulator', '1')` and reload.
The sign-in appears and uses made-up accounts. This switch does nothing on the live site.

## 5. Preset maps

The menu's presets ship with their maps, in `public/presets`. The **Refresh preset maps** workflow updates
them on the 9th of each month and redeploys the site if anything changed.

- **Run it now**: **Actions → Refresh preset maps → Run workflow**. It can take a while: it's deliberately
  slow, to be polite to the volunteer map servers.
- **If it fails**, it opens an issue titled *Preset map refresh failed*. The old maps stay in place, so
  nothing is broken; the next clean run closes the issue.
- **If the repository goes quiet**, GitHub turns off scheduled workflows in public repositories after 60 days
  without activity. Turn it back on from the same page.

**Add a preset**: add it to `PLACES` in [`src/ui/places.ts`](src/ui/places.ts) with a new `slug` and one
`type` (the group it's listed in), then:

```sh
npx tsx tools/fetch_presets.ts YOUR_SLUG
npx tsx tools/bake_elevation.ts
```

Commit the two new files in `public/presets`. Don't rename an existing `slug`: its files are named after it.

## 6. Troubleshooting

| What you see | What to do |
|---|---|
| No sign-in on the globe or in Settings | `CLOUD` in `src/cloud/config.ts` is still `null`, or the deploy hasn't finished. Reload the page. |
| "Sign-in isn't set up for this address" | Add the domain to **Authorized domains** (3.2, step 4). |
| "The cloud said no" | The access rules aren't published, or are out of date (3.4). When posting a photo hunt, it can also mean another went up in the same place less than a minute ago. |
| "Your browser blocked the sign-in window" | Allow pop-ups for the site and try again. |
| "It didn't work: try again in a while" | Check that Google is enabled in **Sign-in method** and that the four config values are right. The browser console has the exact error, on a line starting `sync`. |
| "Busy today: it'll try again later" | A free daily limit was reached. See **Usage** in Firestore. |
| "No connection", or "sync waiting" on the globe | The device is offline or Firebase can't be reached. It tries again by itself. |
| A player's progress is missing | Check whether they played at the `http://` address (section 2), in another browser, or in a private window, or signed in with another Google account. |
| The site didn't update after a push | Look at **Actions** for a failed run, and for `[skip ci]` in the last commit message. |
