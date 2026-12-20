# clips/

Screenshots of the streams, one folder per stream id from `data/streams.json`.

```
clips/
  china-shanghai-2026-12-08/
    shanghai_ronaldo.png
    shanghai_crowd.png
    thumbs/
      shanghai_ronaldo.webp
```

- Name files `city_context.png`. The city is the first word, the rest is the context.
- `thumbs/` is optional. List a thumbnail in the clip's `thumb` field (`thumbs/shanghai_ronaldo.webp`).
- Recap collages do not go here. They live in `recaps/`.
