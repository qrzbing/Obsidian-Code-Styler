# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

See this project's [releases](/../../../releases).
<!-- Create a new release using `npm version x.y.z`` (or increment `z` with `patch`, `y` with `minor` and `x` with `major`) -->
<!-- Rerelease a broken release with `npm run rerelease`-->
<!-- Revert a broken commit using `gitrev commitSHA` (`git reset --hard commitSHA && git push --force origin commitSHA:master`) -->

<!-- Types of Changes -->
<!-- ### Added -->
<!-- ### Changed -->
<!-- ### Deprecated -->
<!-- ### Removed -->
<!-- ### Fixed -->
<!-- ### Security -->
<!-- ### Notes -->

## [Unreleased]

## [1.1.15] - 2026-12-10

### Fixed

- Restore native Live Preview fence editing, including direct clicking, cursor positioning and text selection, without an edit button.
- Remove the ordinary-fence preview replacement and wrapping overrides; retain the editor's native wrapping and the existing horizontal scrolling in rendered codeblocks, references and code file embeds.

## [1.1.14] - 2026-12-09

### Fixed

- Keep unwrapped Live Preview code inside each codeblock's horizontal scroll area instead of overflowing its background or scrolling the whole editor.
- Use the global wrapping setting for ordinary fence previews, including fences without a language; the default is unwrapped lines.

### Changed

- Temporarily wrap ordinary fenced code while editing and restore the preview when the selection leaves the block, preserving folding and source text.
- Share the existing detached rendering pipeline between ordinary fences, references and local code embeds.

## [1.1.13] - 2026-12-09

### Fixed

- Apply explicit `unwrap`, `unwrap:true`, `unwrap:false`, and `wrap` parameters to editable fenced codeblocks in Live Preview, including highlighted lines and blocks with line numbers.
- Keep long unwrapped lines reachable through the editor's horizontal scrolling while preserving the cursor-buffer workaround that prevents extra visual lines.

### Notes

- Fences without an explicit wrapping parameter and Source mode retain their existing behavior; global wrapping settings continue to apply to rendered previews.
- In editable fences, `unwrap:inactive` behaves like `unwrap:true` to keep text selection stable. Rendered previews retain the existing hold-to-wrap behavior.

## [1.1.12] - 2026-12-09

### Changed

- Disable line numbers by default for ordinary codeblocks and local code file embeds, including embeds with line selections.
- Enable line numbers by default for `reference` blocks with or without `lines`, while preserving explicit `ln:true` and `ln:false` parameters.

### Notes

- Existing theme settings are preserved. Turn off line numbers in the theme settings if they were previously enabled.

## [1.1.11] - 2026-12-09

### Added

- Embed local source and plain-text files with `![[file|@selection #highlights title:... unwrap:...]]` in reading mode and Live Preview, sharing reference rendering and source line numbers.
- Refresh affected local embeds after source changes, with batched reads, deferred hidden views and cleanup when embeds are removed.
- Show a header refresh button after changes to embedded source files larger than 256 KiB, avoiding repeated automatic reads and highlighting while keeping the initial display intact.
- Treat each comma in reference `lines` as one `...` line, including leading, trailing, and consecutive commas; ignore whitespace in the expression.

### Fixed

- Preserve a code embed's current fold state when refreshing its source.
- Keep title and reference parameters separate when a header contains multiple Markdown links.
- Preserve literal backtick fences in referenced source and use the correct app instance when checking editor ignore settings.

## [1.1.10] - 2026-12-08

### Fixed

- Open local reference header links inside the vault, reusing the source path while preserving filename labels and explicit link targets.
- Prevent title links and their child elements from toggling codeblock folding in reading mode and Live Preview.
- Reserve header space for buttons and truncate long titles without changing their link destinations.
- Avoid overlapping edit and fold controls with Obsidian 1.15's toolbar structure, and avoid duplicate icons on native SVG copy buttons.

## [1.1.9] - 2026-12-08

### Removed

- Remove the `start` and `end` reference parameters; use `lines` to select source ranges.

### Fixed

- Preserve leading and trailing whitespace and indentation when referencing an entire file without `lines`.
- Display reference ranges only after highlighting and selection are complete, without briefly showing the full file.
- Avoid repeated source reads and quadratic highlighted-HTML splitting when rendering long references.

## [1.1.8] - 2026-11-30

### Added

- Select multiple source ranges in a reference codeblock with `lines: "1-3,5-10,20-29"`.
- Preserve source line numbers and highlights, with plain `...` separators included when copying.

### Fixed

- Preserve multiline syntax highlighting context and leading whitespace in `lines` references.
- Correct quoted title and fold-label parsing and restore TypeScript builds.
- Restore ESLint and Stylelint checks and add reference and parameter parsing tests.

### Changed

- Publish this fork through GitHub Releases for installation with BRAT.
- Validate version metadata, lint, test, and build on Node.js 24 before publishing.

## [1.1.7] - 2024-02-23

### Fixed

- Settings Updates fix properly

## [1.1.6] - 2024-02-23

### Fixed

- Settings Updates

## [1.1.5] - 2024-02-21

### Added

- Reference codeblocks for referencing local and external files
  - Markdown links, local links and html links
  - Syntax Highlighting
- YAML frontmatter Syntax Highlighting in source mode

### Changed

- URLs can now be linked in codeblock title references

## [1.1.4] - 2023-11-28

### Added

- Added markdown links and wikilinks in comments

### Changed

- Made `MarkdownRenderer.render` to use `plugin` as component
- Changed Language information to single dictionary

## [1.1.3] - 2023-11-27

### Fixed

- Fix reference parsing and added markdown links

## [1.1.2] - 2023-11-27

### Fixed

- Inline Code right spacing bug fixed

### Added

- Compatibility with slides core plugin

## [1.1.1] - 2023-11-27

### Fixed

- Fixed CSS issues
- Fixed Regex Parsing and complexity issues

## [1.1.0] - 2023-11-26

### Added

- Added swapping `:` with `=` for parameter setting for compatibility with similar plugins
- Added utilising `{1,3,5-7}` syntax for default highlighting line numbers - note this has no ability to highlight with regex or by word
- Added parsing of rmarkdown codeblock formats
- Added links to codeblock headers via the `ref` parameter or using a wikilink in the `title` parameter

### Changed

- Changed how `charWidth` is calculated

### Fixed

- Scrolling long codeblocks no longer glitches the margin due to `charWidth` changes

### Notes

- Links do not show up in metadata (i.e. graphs or backlinks), this is an upstream issue with adding links via plugins

## [1.0.11] - 2023-09-02

### Added

- Setting to disable inline code styling
- Added security file
- Added unit testing framework

### Changed

- Modified settings to be more modular
- Changed how headers are built

### Fixed

- Codeblocks in html comments are no longer styled

## [1.0.10] - 2023-08-30

### Added

- Added ability to parse codeblock rendered in settings
- Added ability to rerelease versions if build fails

### Changed

- Changed how line numbers are hidden/shown
- Changed how inline code syntax highlighting setting is implemented

### Fixed

- Fixed `wrap` parameter bug (on click would unwrap)

## [1.0.9] - 2023-08-25

### Added

- Added ability to parse execute code codeblock parameters
- Added automated settings updates between versions

### Changed

- Changed `ViewPlugins` to `StateFields`

### Fixed

- Dealt with removing decorations in source mode properly (headers, fold regions)
- Fixed limiting behaviour in source mode apart from codeblock line styling
- Cursor unfold/refold is now based on full range
- Fixed small CSS bugs

## [1.0.8] - 2023-08-23

### Added

- Added fold commands
- `run-*` implemented by the execute code plugin are treated as their original language with an update script to pull current values

### Changed

- Refactored editing view codeblock parsing to use callbacks in a loop function
- Can now update default themes
- Changed how header and sub-elements are hidden
- Changed how edit mode folds codeblocks
- Changed variable names from collapse to fold

### Fixed

- Compatibility with the [blur plugin](https://github.com/gapmiss/blur)
- Removing codeblock languages now doesn't make folded codeblocks disappear

## [1.0.7] - 2023-08-16

### Added

- Added framework for reuse of loop in editing view and for commands

### Changed

- Only style scrollbar if theme already styles it
- Automatic update doesn't change changelog heading levels

### Fixed

- Added full message to automatic release
- Fixed Blue Topaz line wrapping priority bug
- Fixed dataviewjs glitching bug

## [1.0.6] - 2023-08-15

### Added

- CSS linting added
- Automated packaging and releasing

### Changed

- Replaced deprecated `MarkdownRenderer.renderMarkdown` to `MarkdownRenderer.render`
- Changed parsing of HTML tags

### Fixed

- Parsing error for codeblock delimiters
- Readded scrollbar after css bug caused it to disappear
- Fixed `wrap` parameter actually applying class `.unwrapped`

## [1.0.5] - 2023-08-11

### Added

- Linting

### Changed

- Some refactoring of code

### Fixed

- Re-add wrap implementations

## [1.0.4] - 2023-08-09

### Added

- Add `wrap` as alias to `unwrap:false` and `unwrap` as alias to `unwrap:true`

### Changed

- Round up heights to prevent rounding error scrollbars from appearing
- Convert transitions so `max-height` is only applied temporarily for animations
- Codeblock processor languages do not get styled by default and must be whitelisted for styling

### Fixed

- Escape HTML strings properly
- Prevent jumping when typing and seamless editing side-by-side

## [1.0.3] - 2023-08-08

### Added

- Re-renders on changes to relevant settings

### Fixed

- Multiline tokens are retained
- Scroll issues are fixed (apart from small near-empty codeblocks)

## [1.0.2] - 2023-08-04

### Changed

- Added some language name aliases

### Fixed

- Fixed `arduino` language colour
- Fixed minimal theme readable line length issue

## [1.0.1] - 2023-07-11

### Added

- Added inline code syntax highlighting
- Added inline code titles and icons

### Changed

- Replaced `color` with `colour`
- Cursoring horizontally into codeblocks temporarily uncollapses them until the cursor is outside the codeblock

### Fixed

- Bug where cursoring into codeblocks and typing to make them disappear is fixed

## [1.0.0] - 2023-07-08

### Notes

- Initial release.
- Built upon a fork from the [Codeblock Customizer Plugin](https://github.com/mugiwara85/CodeblockCustomizer).

### Added

- Added smooth folding transition in reading mode.
- Added button animations.
- Added ignore parameter and YAML setting.
- Added line wrapping settings and parameters.
- Added line numbering parameters.
- Added dynamic line number margin sizing in reading mode and editing mode.
- Added regex line highlighting.
- Added optional fold placeholder parameter and settings.
- Added default theme which uses existing css variables.
- Added current line indicator via line number colour.
- Added colour styling for buttons.
- Added gradient highlighting with colour stop settings.
- Added header font size and family customization.
- Added icon customizability.
- Added codeblock curvature setting.
- Added optional language border setting.
- Added optional redirecting of language colours and icons.
- Added compatibility with many popular themes and ability for theme specific corrections.
- Added compatibility with the [execute code plugin](https://github.com/twibiral/obsidian-execute-code), [code preview plugin](https://github.com/zjhcn/obsidian-code-preview), [file include plugin](https://github.com/tillahoffmann/obsidian-file-include) and [admonitions plugin](https://github.com/javalent/admonitions).
- Added automatic release on tag addition using github workflows.
- Added issue and pull request templates.
- Added other supporting documents such as [CONTRIBUTING](.github/CONTRIBUTING.md).
- Added plugin automatically applies to open pages when loaded now.
- Added compatibility within callouts
- Added compatibility within lists

### Changed

- Refactored large portions of code.
  - Changed settings structure.
    - Combined light and dark themes to single theme.
  - Restructured codemirror extensions.
  - Restructured markdown post-processor.
  - Refactored how runtime styles are applied.
- Disabled markup in source mode.
- Separated ignored languages from ignored codeblocks to allow for better parsing.
- Changed how line numbers are spaced in reading mode.
- Updated [README](README.md).
- Removed `none` language from supported languages since it is used by obsidian for codeblocks without a language

[Unreleased]: /../../compare/1.1.15...HEAD
[1.1.15]: /../../compare/1.1.14...1.1.15
[1.1.14]: /../../compare/1.1.13...1.1.14
[1.1.13]: /../../compare/1.1.12...1.1.13
[1.1.9]: /../../compare/1.1.8...1.1.9
[1.1.8]: /../../compare/1.1.7...1.1.8
[1.1.7]: /../../compare/1.1.6...1.1.7
[1.1.6]: /../../compare/1.1.5...1.1.6
[1.1.5]: /../../compare/1.1.5...1.1.5
[1.1.4]: /../../compare/1.1.3...1.1.4
[1.1.3]: /../../compare/1.1.2...1.1.3
[1.1.2]: /../../compare/1.1.1...1.1.2
[1.1.1]: /../../compare/1.1.0...1.1.1
[1.1.0]: /../../compare/1.1.0...1.1.0
[1.0.11]: /../../compare/1.0.10...1.0.11
[1.0.10]: /../../compare/1.0.9...1.0.10
[1.0.9]: /../../compare/1.0.8...1.0.9
[1.0.8]: /../../compare/1.0.7...1.0.8
[1.0.7]: /../../compare/1.0.6...1.0.7
[1.0.6]: /../../compare/1.0.5...1.0.6
[1.0.5]: /../../compare/1.0.4...1.0.5
[1.0.4]: /../../compare/1.0.3...1.0.4
[1.0.3]: /../../compare/1.0.2...1.0.3
[1.0.2]: /../../compare/1.0.1...1.0.2
[1.0.1]: /../../compare/1.0.0...1.0.1
[1.0.0]: /../../releases/tag/1.0.0
