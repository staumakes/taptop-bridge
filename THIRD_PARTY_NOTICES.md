# Third-party notices

Taptop Bridge installs these npm packages (versions locked in `package-lock.json`). They are not copied into this repository; `npm ci` downloads them with their own license files.

| Package | Version | License |
| --- | --- | --- |
| postcss | 8.5.27 | MIT |
| parse5 | 8.1.1 | MIT |
| entities | 9.0.0 | BSD-2-Clause |
| nanoid | 3.3.18 | MIT |
| picocolors | 1.1.1 | ISC |
| source-map-js | 1.2.2 | BSD-3-Clause |

## Design skills shipped with Bridge

These agent skills are copied without changes into `system/vendor-skills/` (each folder keeps its licence file and a `SOURCE.md`; repository and commit are in `system/vendor-skills/manifest.json`) and placed in `.claude/skills/` and `.agents/skills/`.

| Skill | Source | License |
| --- | --- | --- |
| frontend-design | https://github.com/anthropics/skills | Apache-2.0 |
| emil-design-eng, apple-design, improve-animations, choreograph, animation-performance, review-animations | https://github.com/emilkowalski/skills (© Emil Kowalski) | MIT |

Taptop is a trademark of its owner. This project is independent and not affiliated with Taptop.
