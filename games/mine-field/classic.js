// Mine Field, Classic look: how the game looked before Sounding. Kept as it was; see sonar.js for the
// look that is worked on.
WorkGames.mineField = WorkGames.mineField || {};
WorkGames.mineField.classic = function classic() {
  'use strict';
  return {
    flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v18" stroke="#e8eef5" stroke-width="2.2" stroke-linecap="round"/><path d="M8 3.5l10 4.5-10 4.5z" fill="#ff3b30"/><path d="M4.5 21h7" stroke="#e8eef5" stroke-width="2.2" stroke-linecap="round"/></svg>',
    mine: '<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="#0b0f14" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/></g><circle cx="12" cy="12" r="6" fill="#0b0f14"/><circle cx="10" cy="10" r="1.8" fill="#fff" opacity=".8"/></svg>',
    on() {},
    remove() {},
  };
};
