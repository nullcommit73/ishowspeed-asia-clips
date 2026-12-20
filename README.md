# IShowSpeed Asia Clips (IAC)

A static archive of screenshots taken from IShowSpeed Asia Tour streams. Clips are grouped per stream, each clip gets the video timestamp it was captured at, and every image can be opened in an inspector with zoom. A second page holds one recap collage per stream, grouped by country.

Unofficial fan archive. Not affiliated with IShowSpeed or any platform. Screenshots belong to their respective owners.

## Run it

No build step, no dependencies. Serve the folder over HTTP (opening `index.html` from disk will not work because the data files are loaded with XHR):

```
python3 -m http.server 8000
```

Then open `http://localhost:8000`. On GitHub Pages it works as is.

## Two data files

| File | Holds | Images live in |
|---|---|---|
| `data/streams.json` | streams and their clips | `clips/<stream-id>/` |
| `data/recaps.json` | recap collages per country | `recaps/<country-id>/` |

Both ship empty. Add content through the Tools page, or edit the JSON by hand.

## Stream shape

```json
{
  "id": "china-shanghai-2026-12-08",
  "country": "China",
  "city": "Shanghai",
  "title": "Shanghai stream",
  "date": "2026-12-08",
  "utcOffset": "+08:00",
  "startTime": "19:30:00",
  "videoUrl": "https://www.youtube.com/live/VIDEO_ID",
  "videoDuration": "3:10:00",
  "clips": [
    { "file": "shanghai_ronaldo.png", "title": "Ronaldo", "capturedAt": "19:58:12" }
  ]
}
```

- `id`: lowercase letters, digits and hyphens. The `recap-` prefix is reserved.
- `capturedAt`: a clock time on the stream date (in the stream's offset), or a full ISO datetime with an offset.
- `videoTime` (optional, per clip): the time read off the player. It overrides the clock calculation.
- At most 10 clips per stream (`settings.maxClipsPerStream`).

## How the timestamp is worked out

```
elapsed = capturedAt - streamStart + startCorrection
```

If the clock time is earlier than the start, it is treated as the next day. The YouTube link opens at that second (`&t=<seconds>s`). Clips without a capture time are listed last and marked untimed.

## File naming

`city_context.png`, for example `shanghai_ronaldo.png`. The context can be several words. When you import images, the city and title are read from the name. The capture time is read from the file's last-modified time in the UTC offset you choose, because the names carry no time.

## Publishing workflow

The site cannot write to the repository by itself. Edits made in the browser are a local draft (localStorage plus IndexedDB). To publish:

1. Tools, then Export, then download the ZIP.
2. Unzip it over the repository.
3. Commit and push to `main`.

The ZIP contains both JSON files plus the clip and recap images. Local-only flags are removed on export.

## Inspector

Drag to pan, wheel or pinch to zoom, `+` / `-` to step, `0` to fit, `1` for 100%, `C` to compare with another clip side by side, `F` to favorite, arrow keys to move between clips, `Esc` to close. Pixels are drawn sharp above 300%.

## Tests

```
npm test
```

Covers time math, parsing, validation, file-name parsing, export formats, the ZIP writer and the collage layout.

## Security notes

No external requests, no inline scripts or styles, and a strict Content-Security-Policy. All text from data files is inserted as text, never as HTML. Only `https` video links are accepted.
