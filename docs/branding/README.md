# Academy logo assets

`public/branding/academies/*.png` are **normalized** copies (2026-11-29). The untouched originals are in
`academy-logos-originals/` (kept outside `public/`). Normalization never recolours, stretches or redraws a mark:

| File | Original issue | Treatment |
|---|---|---|
| abc-football-academy | crest on white, small margin | trimmed to crest, centred on white 512×512 at 92% |
| ajax-academy-uae | horizontal wordmark ("AJAX Academy Dubai") on white | trimmed to the wordmark (92% width). **Still a wordmark — a verified compact Ajax academy emblem is needed from the client** |
| pro-football-academy | gold mark on a black tile with wide black margins + transparent strips | tighter square of the black tile around the gold mark (gold ≈ 92%) |
| psg-academy-uae | crest on a full-bleed blue gradient with wide margins | tighter square of the blue artwork around crest + "UAE" (≈ 92%) |
| shoot-football-academy | shield on white | trimmed + centred. **Not used**: the Shoot/Shooting academy identity is unverified, so it shows an initials placeholder |
| star-football-academy | star mark on white, ~73% fill | trimmed + centred at 92% |
| super-storm-sports-academy | shield on white, ~60% fill | trimmed + centred at 92% |
| we-make-footballers | orange disc, transparent, ~91% fill | trimmed + centred at 92% (transparent) |

Method: content box = pixels visibly darker than white (white-background files), alpha > 24 (transparent files) or
clearly different from the artwork background (PSG blue, Pro gold-on-black); crop; fit inside 471×471 (92% of 512)
with lanczos3; centre on a 512×512 canvas of the original background. Done with `sharp` 0.35.5.
`AcademyLogo` (`src/components/academies/academy-logo.tsx`) therefore adds only a 1–3 px frame.
