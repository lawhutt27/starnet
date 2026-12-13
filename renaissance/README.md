# 2nd Renaissance

A desktop research crew for history films. You give it a story, a theme or a historical figure. Seven agents find real
archive photos, recordings and film, check the rights on each item, write a research dossier and a narration draft,
and pack it all into a **Story Kit** folder that you edit in Cinematic Lab. No AI-generated media.

Built to run on a 4 GB Windows PC: plain Node.js with no npm packages, a browser-based interface with no build step,
and the heavy thinking done by a cloud model (or a small local model if you prefer free).

> Status: Phase 1 preview. The Cinematic Lab "Import Story Kit" button and automatic YouTube earnings come in later
> phases (see the blueprint).

## Install it (Windows desktop app)

1. On GitHub, open the **Actions** tab of this repository, then the latest **2nd Renaissance desktop** run.
2. Under **Artifacts**, download **2nd-Renaissance-Windows-installer** and unzip it.
3. Double-click `2nd Renaissance_0.1.0_x64-setup.exe`. Windows may say "Windows protected your PC" because the app
   is new and unsigned: click **More info**, then **Run anyway**. It installs for your account only, no admin needed.
4. Open **2nd Renaissance** from the Start menu. It opens in its own window. Closing the window stops the app.

Everything the app needs, including its engine, is inside the installer. Nothing else to install.

## Or run it from the source folder

1. Install **Node.js LTS** (version 20 or newer) from https://nodejs.org.
2. Download this repository (**Code > Download ZIP** on the `2nd-renaissance` branch) and unzip it.
3. In the `renaissance` folder, double-click **Start 2nd Renaissance.cmd**. The app opens in its own window
   (using Edge's app mode, no browser bars). Closing the window stops the app.

On Mac or Linux: `cd renaissance && node server.js --window`.

## First run: connect a brain

The welcome screen asks how the crew should think.

- **Cloud brain (recommended on 4 GB).** Choose a provider, paste your API key, press **Test it**, then **Save**.
  OpenRouter is the simplest: one key reaches many models. Get a key at https://openrouter.ai/keys and add a few dollars
  of credit. The default model `openrouter/auto` picks a suitable model for each request.
- **Free, on this PC.** Install Ollama from https://ollama.com/download/windows, then open a terminal and run
  `ollama pull qwen3:1.7b` (about 1.4 GB). Back in Settings, pick it under **Local brain**. Settings shows how much memory
  your PC has and which model size suits it. Using llama.cpp or LM Studio instead? Enter its server address there.
- **Both.** The Team Head, Historian and Script Writer use the cloud; the three archivists and the Rights Desk use the
  local model. This is the cheapest setup that still writes well.

Your keys stay on this PC, in the app's data folder (`%APPDATA%\2nd Renaissance`), readable only by your account.

## Make a story

1. **New story**: type a person, event, place or theme ("The 1927 Mississippi flood"), pick a length and tone,
   press **Start research**.
2. The story page shows the stages (Planning, Researching, Checking rights, Writing, Ready) and a live line for what
   each agent is doing. You can minimise the window; the crew keeps working while it is open.
3. **Waiting on you**: the red badge on *Your stories* counts questions and rights decisions. Answer with the buttons.
   Items marked *You decide* are never downloaded until you press **Use it**.
4. When it says **Ready**, press **Open folder** to see the Story Kit.
5. Changed your mind about an item? Decide on it, then press **Rebuild kit after changes**.

Each story stops before it spends more than its budget (default $1, change it in Settings).

## The Story Kit

```
<story>-kit/
  kit.json        manifest: beats, items, rights, credits (for Cinematic Lab's importer)
  media/          downloaded green items, numbered in beat order (010_, 020_, ...)
  links.csv       items to licence or fetch by hand, with their archive record
  script.md       narration, beat by beat
  narration.srt   timed narration for captions
  dossier.md      research, timeline and citations
  credits.txt     credit lines for your end titles and description
  rights.csv      every item with its rights label and reason
```

In Cinematic Lab today: drag the `media` folder and `narration.srt` into the library. The number prefixes keep beat order.

## Rights labels

| Label | Means |
| --- | --- |
| Use it | Public domain by date, a US federal government work, CC0, or CC BY with its credit line |
| You decide | "No known restrictions", CC BY-SA, after the cut-off with no licence, or no rights information |
| Link only | In copyright, non-commercial or no-derivatives licence, or a paid archive |

US cut-offs move every 1 January and are computed from today's date: in 2026, works published in 1930 or earlier and
sound recordings from 1925 or earlier are public domain. The labels are a sorting guide, not legal advice.

## Where media comes from

Library of Congress, Wikimedia Commons and Internet Archive work with no key. Add a free National Archives key in
Settings for federal photos and newsreels. The Historian also reads Wikipedia and the sources it cites.

## If something goes wrong

- **"No brain is connected"**: Settings, then connect a cloud key or a local model.
- **"Reached its budget"**: raise *Most per story* in Settings, then press **Continue** on the story.
- **A key "didn't work"**: check it was copied whole, and that the account has credit.
- **"Ollama isn't running"**: start Ollama from the Start menu, then reopen Settings.
- **Slow on a 4 GB PC**: use the cloud brain or `qwen3:0.6b`, and close Chrome while a local model is working.
- **The window is blank**: close it and open 2nd Renaissance again. If it stays blank, restart the PC (another program may be using port 8790).

## For developers

- `server.js`: local HTTP server on 127.0.0.1 (API, event stream, interface, modules).
- `core/`: `engine.js` (the only file that touches the engine), `crew.js`, `archives.js`, `rights.js`, `tools.js`,
  `story.js`, `kit.js`, `store.js`.
- `engine/`: StarNet's model providers, agent loop and cost code, copied unchanged by `npm run vendor` (MIT licence,
  see `engine/LICENSE-StarNet`). Don't edit these; re-vendor after pulling upstream.
- `ui/`: plain HTML, CSS and an ES module.
- `desktop/`: the Tauri 2 shell (`src-tauri/src/main.rs`). It bundles Node and the files above, starts `server.js`
  with no console window, and shows the interface in a native window. `.github/workflows/renaissance-desktop.yml`
  builds the installer on GitHub's Windows machines.
- `modules/<id>/`: plug-in features. `index.js` exports `{ id, name, icon, routes: [{ method, path, handler(req, res, ctx) }], panel }`.
  Routes mount at `/api/<id><path>`; `ctx` has `store`, `secrets.get/set/delete`, `json`, `readBody`, `emit`.
  The panel is an ES module exporting `default { title, mount(el, api) }`, shown as a sidebar tab.
- Tests: `npm test` (Node's built-in runner, no dependencies).

2nd Renaissance reuses parts of StarNet's engine under the MIT licence. It is not StarNet and is not endorsed by its
author; StarNet's name and artwork are not used.
