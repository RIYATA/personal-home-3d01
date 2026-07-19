# Snowline Home — OpenAI Build Week Submission

## Elevator pitch

An interactive 3D storybook portfolio where visitors explore a creator’s work through a magical journey built with React, Three.js, and Codex.

## Inspiration

Most portfolios ask visitors to scroll through a collection of cards. I wanted mine to feel like entering a world instead. Snowline Home turns a personal website into an interactive storybook journey: the book opens, a miniature landscape rises from the page, and the visitor begins exploring a magical route with a young witch and her dog.

The project was inspired by illustrated pop-up books, quiet exploration games, and the idea that a portfolio can communicate personality through movement, atmosphere, and discovery—not only through text.

## What it does

Snowline Home is a browser-based 3D portfolio and narrative experience. Visitors can:

- Watch a cinematic storybook opening sequence.
- Enter an explorable firefly forest and follow an unfolding chapter.
- Move through journey nodes including the forest, mountain, cable car, meadow, and camp.
- Discover portfolio work, personal stories, experience, and collaboration interests as parts of the world.
- Switch camera perspectives and use keyboard or touch controls.
- Use optional local voice input as “voice magic,” turning sound into visual feedback without uploading recordings.
- Continue progress across sessions through local save data.

The portfolio is designed as a cohesive experience across desktop and mobile rather than a conventional collection of pages.

## How I built it

The experience is built with React, Three.js, React Three Fiber, Drei, and Vite. Custom Blender assets and animated GLB scenes form the pop-up book, characters, environments, and transitions. A state-driven journey system coordinates chapters, checkpoints, camera behavior, page turns, interactions, loading states, and saved progress.

Codex was used throughout the project as an active building partner: to translate storyboards and art direction into working systems, refactor a large interactive prototype into clearer gameplay modules, diagnose camera and animation issues, build automated state tests, and iterate on responsive UI and performance. This made it possible to move continuously between narrative design, 3D production, frontend engineering, and testing.

## Challenges

The hardest challenge was making a cinematic 3D experience still feel immediate and understandable as a personal homepage. The opening had to establish the world without trapping the visitor in a long animation, while the interface had to explain where to go without covering the scene.

Other challenges included coordinating multiple GLB animations, keeping character and camera motion synchronized, handling progress across several story states, creating readable controls on small screens, and balancing visual density with browser performance.

## Accomplishments that I’m proud of

- Turning a portfolio into a playable story rather than a static showcase.
- Building a complete book-to-world transition with authored 3D assets.
- Combining narrative chapters, portfolio navigation, exploration, and accessibility controls in one interface.
- Creating deterministic state and camera systems that can be tested outside the rendered scene.
- Preserving privacy by keeping voice-reactive features local to the browser.

## What I learned

I learned that strong creative coding depends on treating story, interface, animation, and engineering as one system. Small timing and camera changes can matter as much as large visual additions. I also learned how useful Codex can be when it is given both technical context and artistic intent: it can help maintain coherence across code, assets, tests, and iteration notes instead of only generating isolated components.

## What’s next

Next I plan to polish the complete journey for the Build Week submission, improve mobile framing and performance diagnostics, add a concise guided mode for first-time visitors, publish the experience, and expand the final camp chapter into a memorable conclusion that connects the story back to the work behind it.

## Built with

React, Three.js, React Three Fiber, JavaScript, WebGL, Vite, Blender, GLB, HTML5, CSS3, OpenAI Codex

## Remaining submission materials

- Public demo URL
- Public source repository URL
- 3:2 thumbnail and image gallery
- Public video demo URL
