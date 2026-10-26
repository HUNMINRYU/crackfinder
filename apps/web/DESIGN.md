# CrackFinder Web Design

## Existing visual contract

Preserve the dark/teal dashboard and existing EventCard review flow. This is
an additive stored-photo viewer, not a redesign.

- Colors: canvas `#0d151b`, panel `#101d25`, media `#0d171e`,
  text `#e1e9ed`, `--teal: #58d8bf`, `--muted: #8c9ba5`,
  `--line: #26333d`. Errors reuse `.error` / `.error-banner`.
- Typography: IBM Plex Sans KR for UI, Space Grotesk for numeric labels;
  existing panel titles 13px, labels 12px, metadata 11px.
- Layout: existing `.visual-grid`, `.panel`, `.panel-heading`, `.panel-foot`
  and `.event-meta` are the component system. Panel radius is 8px;
  inner spacing is 20px desktop and 16px on narrow screens.
- Existing breakpoints: 1650, 1150, 900, 600px. Below 600px the visual grid
  becomes one column. The document owns scrolling.
- Depth and motion: existing borders and dark tonal surfaces; no new animation.
  Native controls retain existing focus, hover and disabled styles.

## Stored-photo states

- No inspection: prompt to choose an inspection; no image request.
- Initial loading: status text, never a fake sample image.
- Empty: explicitly no stored photos, not an inference result.
- Ready: latest stored photo by default; native labeled select for older photos.
  Show capture timestamp, frame, stable device ID, camera, dimensions and `AI 분석 미실행`.
  Existing photos with no device identity say `미기록 · 기존 사진`; never infer their source.
- API error: alert with retry; if data exists, label it as the last received
  list, potentially stale. Keep only data belonging to the selected inspection.
- Image loading/error: status or alert next to the image, retry on failure.
  Every photo selection starts with a new image state.
- Inspection switch: remount the panel, discard previous photos and ignore
  outstanding requests from the old panel.

Images have explicit source dimensions, full-width containment without cropping,
and a 280px maximum viewing height (210px below 600px). Long metadata wraps;
selects and grid children may shrink. Loading/error text uses live status/alert
roles, photos have descriptive alt text, and controls remain keyboard accessible.

Browser QA and final visual review are owned by the parent task. Existing
typography and legacy styling are preserved rather than broadly normalized.
