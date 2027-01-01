// Single source of truth for every setting: UI, defaults, search, presets.
// `local: true` => stays on this device (not synced).

export const GROUPS = [
  { id: 'banish', title: 'Banish', blurb: 'Remove from playlists, then skip.' },
  { id: 'keep', title: 'Keep', blurb: 'Add to Liked Songs, plus optional follow-ups.' },
  { id: 'enlist', title: 'Enlist', blurb: 'Favorite playlists and the checklist.' },
  { id: 'flight', title: 'Flight', blurb: 'Maybe-mode: sample snippets, then decide.' },
  { id: 'taster', title: 'Taster', blurb: 'One-song maybe-mode.' },
  { id: 'playback', title: 'Playback & library', blurb: 'Polling, library scanning, undo.' },
  { id: 'gestures', title: 'Swipes', blurb: 'Swipe the album art. Per device.' },
  { id: 'swipemode', title: 'Swipe mode', blurb: 'Full-screen card mode. Per device.' },
  { id: 'keys', title: 'Keyboard shortcuts', blurb: 'Click a binding to record a new key.' },
  { id: 'look', title: 'Look & feel', blurb: 'Tiles, inks, motion, haptics.' },
  { id: 'sync', title: 'Sync & device', blurb: 'Keep phone and computers in step.' },
];

export const ACTIONS = [
  { id: 'none', label: 'Nothing' },
  { id: 'playpause', label: 'Play / pause' },
  { id: 'next', label: 'Next track' },
  { id: 'prev', label: 'Previous track' },
  { id: 'keep', label: 'Keep' },
  { id: 'banish', label: 'Banish (asks to confirm)' },
  { id: 'enlist', label: 'Enlist (quick targets)' },
  { id: 'enlistMenu', label: 'Open enlist checklist' },
  { id: 'flight', label: 'Flight on/off' },
  { id: 'taster', label: 'Taster' },
  { id: 'undo', label: 'Undo' },
  { id: 'swipemode', label: 'Swipe mode on/off' },
  { id: 'shuffle', label: 'Shuffle on/off' },
  { id: 'repeat', label: 'Cycle repeat' },
  { id: 'seekFwd', label: 'Seek +10s' },
  { id: 'seekBack', label: 'Seek -10s' },
  { id: 'full', label: 'Hear it all (during a decision)' },
  { id: 'replay', label: 'Replay snippets (during a decision)' },
  { id: 'power', label: 'SpotClean on/off' },
  { id: 'devices', label: 'Devices' },
  { id: 'settings', label: 'Settings' },
  { id: 'help', label: 'Shortcut help' },
];

export const DEFAULT_KEYS = {
  playpause: 'space', next: 'n,arrowright', prev: 'p,arrowleft', keep: 'k', banish: 'x',
  enlist: 'e', enlistMenu: 'shift+e', flight: 'f', taster: 't', undo: 'u,ctrl+z,meta+z',
  swipemode: 'w', shuffle: 's', repeat: 'r', seekFwd: 'shift+arrowright', seekBack: 'shift+arrowleft',
  full: 'l', replay: 'y', power: 'o', devices: 'd', settings: ',', help: '?,h',
};

const S = (key, group, label, type, def, extra = {}) => ({ key, group, label, type, default: def, ...extra });

const DEFAULT_SNIPPETS = [{ at: 20, len: 10 }, { at: 60, len: 10 }, { at: 80, len: 10 }];
const TIMEOUT_OPTS = [
  { v: 'skip', l: 'Skip it' }, { v: 'banish', l: 'Banish it' }, { v: 'keep', l: 'Keep it' }, { v: 'pause', l: 'Stay paused' },
];

function engineSettings(p, group, extra = {}) {
  const dep = p === 'taster' ? { enabledWhen: ['taster.useFlight', false] } : {};
  return [
    S(`${p}.snippets`, group, 'Snippets', 'snippets', DEFAULT_SNIPPETS, {
      info: 'Each row is one sample: where it starts (as % of the song) and how many seconds it plays. Add or remove rows to change the count.',
      keywords: 'sample count length seconds percent position 20 60 80', ...dep }),
    S(`${p}.decisionSec`, group, 'Decision time', 'number', 20, {
      min: 0, max: 300, step: 1, unit: 's',
      info: 'How long you get to decide after the last snippet. 0 = no limit (wait for you).', keywords: 'timer countdown', ...dep }),
    S(`${p}.onTimeout`, group, 'If time runs out', 'select', 'skip', {
      options: p === 'taster' ? [...TIMEOUT_OPTS, { v: 'resume', l: 'Just resume playing' }] : TIMEOUT_OPTS,
      info: 'What happens when you do not decide in time.', ...dep }),
    S(`${p}.afterKeep`, group, 'After Keep / Enlist', 'select', p === 'taster' ? 'resume' : 'next', {
      options: p === 'taster'
        ? [{ v: 'resume', l: 'Resume this song' }, { v: 'next', l: 'Go to next song' }]
        : [{ v: 'next', l: 'Next song (keep sampling)' }, { v: 'full', l: 'Play this one in full first' }],
      info: 'What to do once you have kept or enlisted a song.', ...dep }),
    ...extra,
  ];
}

export const SCHEMA = [
  // ---- Banish
  S('banish.confirm', 'banish', 'Confirmation', 'select', 'hold', {
    options: [{ v: 'hold', l: 'Press and hold' }, { v: 'tap', l: 'Tap twice' }, { v: 'off', l: 'No confirmation' }],
    info: 'Guards against accidental banishes. Hold = press and hold the button. Tap twice = a confirm button appears. Keyboard and swipes always use the confirm button unless this is Off.',
    keywords: 'safety accident protect' }),
  S('banish.holdMs', 'banish', 'Hold duration', 'number', 650, { min: 250, max: 2500, step: 50, unit: 'ms', keywords: 'long press' }),
  S('banish.protect', 'banish', 'Never remove from', 'playlists', [], {
    info: 'Banish will leave these playlists alone, even if the song is in them.' }),
  S('banish.unlike', 'banish', 'Also remove from Liked Songs', 'toggle', false),
  S('banish.skipAfter', 'banish', 'Skip afterwards', 'toggle', true),
  S('banish.verify', 'banish', 'Verify removal', 'toggle', true, {
    info: 'Re-reads the playlists after removing to confirm the song is really gone (small playlists only; larger ones trust the API response).' }),

  // ---- Keep
  S('keep.toggleOff', 'keep', 'Keep again to un-like', 'toggle', true, {
    info: 'When the song is already liked, pressing Keep removes the like.' }),
  S('keep.skipAfter', 'keep', 'Skip afterwards', 'toggle', false),
  S('keep.removeFrom', 'keep', 'Remove from playlists afterwards', 'select', 'none', {
    options: [{ v: 'none', l: 'No' }, { v: 'selected', l: 'Only the ones I pick' }, { v: 'all', l: 'All editable playlists' }],
    info: 'Handy for “Discover” style playlists: once kept, take the song out of them.' }),
  S('keep.removeList', 'keep', 'Remove from these', 'playlists', [], { enabledWhen: ['keep.removeFrom', 'selected'] }),
  S('keep.enlistAfter', 'keep', 'Also enlist to quick targets', 'toggle', false),

  // ---- Enlist
  S('enlist.favorites', 'enlist', 'Favorite playlists', 'playlists', [], {
    info: 'Shown first in the checklist.' }),
  S('enlist.quick', 'enlist', 'Quick targets (one tap)', 'playlists', [], {
    info: 'The Enlist button adds to all of these at once. If empty, it opens the checklist.' }),
  S('enlist.showAll', 'enlist', 'List non-favorites too', 'toggle', true),
  S('enlist.skipAfter', 'enlist', 'Skip afterwards', 'toggle', false),

  // ---- Flight / Taster
  ...engineSettings('flight', 'flight', [
    S('flight.skipLiked', 'flight', 'Auto-skip songs already liked', 'toggle', false, { info: 'Saves time when you only want new music.' }),
    S('flight.skipInPlaylists', 'flight', 'Auto-skip songs already in a playlist', 'toggle', false),
    S('flight.autoPlay', 'flight', 'Start playing when turned on', 'toggle', true),
  ]),
  S('taster.useFlight', 'taster', 'Use Flight settings', 'toggle', true, {
    info: 'Turn off to give Taster its own snippets, timer and outcomes.' }),
  ...engineSettings('taster', 'taster', [
    S('taster.resumeFrom', 'taster', 'Resume from', 'select', 'origin', {
      options: [{ v: 'origin', l: 'Where I was' }, { v: 'start', l: 'Song start' }, { v: 'here', l: 'Where the last snippet ended' }] }),
  ]),

  // ---- Playback & library
  S('playback.pollMs', 'playback', 'Idle poll interval', 'number', 4000, { min: 1500, max: 15000, step: 500, unit: 'ms', keywords: 'refresh rate limit battery' }),
  S('playback.pollEngineMs', 'playback', 'Poll interval during Flight', 'number', 1500, { min: 700, max: 5000, step: 100, unit: 'ms' }),
  S('playback.keepAwake', 'playback', 'Keep screen awake during Flight', 'toggle', true, {
    local: true, info: 'Phones throttle background pages, which would stall snippet timing. Needs the screen on.' }),
  S('library.scope', 'playback', 'Playlists to scan', 'select', 'editable', {
    options: [{ v: 'editable', l: 'Mine + collaborative' }, { v: 'all', l: 'Also followed (read-only chips)' }],
    info: 'Spotify has no “which playlists contain this song” endpoint, so SpotClean keeps a local index.' }),
  S('library.exclude', 'playback', 'Ignore these playlists', 'playlists', [], { info: 'Never scanned or touched.' }),
  S('undo.max', 'playback', 'Undo history size', 'number', 30, { min: 1, max: 200, step: 1 }),
  S('undo.resume', 'playback', 'Undo goes back to the song', 'toggle', true, { info: 'After undoing a banish/keep that skipped, play the song again.' }),

  // ---- Swipes (local)
  S('swipe.enabled', 'gestures', 'Swipe gestures', 'toggle', true, { local: true }),
  S('swipe.right', 'gestures', 'Swipe right', 'action', 'keep', { local: true }),
  S('swipe.left', 'gestures', 'Swipe left', 'action', 'next', { local: true }),
  S('swipe.up', 'gestures', 'Swipe up', 'action', 'enlistMenu', { local: true }),
  S('swipe.down', 'gestures', 'Swipe down', 'action', 'none', { local: true,
    info: 'Destructive actions (Banish) always ask for confirmation, even from a swipe.' }),
  S('swipe.threshold', 'gestures', 'Distance needed', 'number', 90, { local: true, min: 40, max: 220, step: 5, unit: 'px' }),

  // ---- Swipe mode (local)
  S('swipemode.play', 'swipemode', 'How songs play', 'select', 'normal', { local: true,
    options: [{ v: 'normal', l: 'Play normally' }, { v: 'start', l: 'Start each song partway in' }, { v: 'flight', l: 'Sample with Flight (snippets, then decide)' }],
    info: 'Normal: the song just plays and you swipe whenever. Partway: each new song jumps ahead to the spot below. Flight: plays short samples and waits for your swipe, and turns Flight off again when you leave the mode.',
    keywords: 'preview snippets maybe' }),
  S('swipemode.startAt', 'swipemode', 'Jump to', 'number', 35, { local: true, min: 0, max: 90, step: 5, unit: '% of the song', enabledWhen: ['swipemode.play', 'start'] }),
  S('swipemode.right', 'swipemode', 'Swipe right', 'action', 'keep', { local: true }),
  S('swipemode.left', 'swipemode', 'Swipe left', 'action', 'next', { local: true }),
  S('swipemode.up', 'swipemode', 'Swipe up', 'action', 'enlist', { local: true }),
  S('swipemode.down', 'swipemode', 'Swipe down', 'action', 'none', { local: true }),
  S('swipemode.advance', 'swipemode', 'Go to the next song after Keep / Enlist / Banish', 'toggle', true, { local: true,
    info: 'Turn off to stay on the same song after the action.' }),
  S('swipemode.banishConfirm', 'swipemode', 'Banish by swipe', 'select', 'confirm', { local: true,
    options: [{ v: 'confirm', l: 'Ask me to confirm' }, { v: 'undo', l: 'Do it right away (with an Undo button)' }],
    info: 'Only matters if you assign Banish to a swipe direction.' }),
  S('swipemode.threshold', 'swipemode', 'Distance needed', 'number', 110, { local: true, min: 60, max: 260, step: 5, unit: 'px' }),
  S('swipemode.chips', 'swipemode', 'Show playlist chips on the card', 'toggle', true, { local: true }),

  // ---- Keys
  ...ACTIONS.filter((a) => DEFAULT_KEYS[a.id] !== undefined).map((a) =>
    S(`keys.${a.id}`, 'keys', a.label.replace(/ \(.*\)/, ''), 'shortcut', DEFAULT_KEYS[a.id], { keywords: 'keyboard hotkey binding' })),

  // ---- Look
  S('ui.theme', 'look', 'Theme', 'select', 'night', { options: [{ v: 'night', l: 'Night azulejo' }, { v: 'paper', l: 'Paper' }] }),
  S('ui.palette', 'look', 'Ink palette', 'select', 'azulejo', {
    options: [{ v: 'azulejo', l: 'Azulejo (cobalt, teal, pink, amber)' }, { v: 'prism', l: 'Prism (orange, magenta, violet, yellow)' },
      { v: 'verdant', l: 'Verdant (green, aqua, pink, lime)' }, { v: 'ember', l: 'Ember (red, magenta, plum, gold)' }, { v: 'fiesta', l: 'Fiesta (pink, orange, yellow, red)' },
      { v: 'marine', l: 'Marine (blue, cyan, green, violet)' }, { v: 'nocturne', l: 'Nocturne (violet, blue, pink, teal)' }],
    keywords: 'colors gradient risograph' }),
  S('ui.driftSec', 'look', 'Color drift cycle', 'number', 120, { min: 20, max: 600, step: 10, unit: 's', keywords: 'speed animation gradient' }),
  S('ui.motion', 'look', 'Animation', 'select', 'auto', {
    local: true, options: [{ v: 'auto', l: 'Follow system' }, { v: 'on', l: 'Always' }, { v: 'off', l: 'Off' }] }),
  S('ui.grain', 'look', 'Paper grain', 'number', 35, { local: true, min: 0, max: 100, step: 5, unit: '%' }),
  S('ui.haptics', 'look', 'Haptic buzz', 'toggle', true, { local: true }),

  // ---- Sync & device
  S('device.name', 'sync', 'This device’s name', 'text', '', { local: true, placeholder: 'e.g. Pixel, MacBook' }),
  S('sync.url', 'sync', 'Sync server URL', 'text', '', {
    local: true, placeholder: 'https://spotclean-sync.you.workers.dev',
    info: 'Optional. Deploy worker/ (see README) and paste its URL on every device. Leave empty to stay local.' }),
  S('sync.intervalSec', 'sync', 'Sync interval', 'number', 8, { local: true, min: 3, max: 120, step: 1, unit: 's' }),
];

export const BY_KEY = Object.fromEntries(SCHEMA.map((s) => [s.key, s]));
export const LOCAL_KEYS = new Set(SCHEMA.filter((s) => s.local).map((s) => s.key));

export const PRESETS = [
  { id: 'balanced', name: 'Balanced', emoji: '◐',
    info: 'The factory defaults: 3 × 10 s samples at 20/60/80 %, 20 s to decide, skip on timeout, hold to banish.',
    values: Object.fromEntries(SCHEMA.filter((s) => /^(flight|banish|keep)\./.test(s.key) && s.type !== 'playlists').map((s) => [s.key, s.default])) },
  { id: 'ruthless', name: 'Ruthless curator', emoji: '✂',
    info: 'Two short samples, 8 s to decide, no mercy on timeout (banishes). Skips songs you already know. Keep also skips ahead.',
    values: { 'flight.snippets': [{ at: 30, len: 8 }, { at: 70, len: 8 }], 'flight.decisionSec': 8, 'flight.onTimeout': 'banish',
      'flight.skipLiked': true, 'flight.skipInPlaylists': true, 'keep.skipAfter': true, 'banish.confirm': 'tap' } },
  { id: 'gentle', name: 'Gentle explorer', emoji: '☼',
    info: 'Four longer samples, 40 s to decide, timeouts just skip. Banish needs a long hold.',
    values: { 'flight.snippets': [{ at: 15, len: 15 }, { at: 40, len: 15 }, { at: 65, len: 15 }, { at: 85, len: 15 }],
      'flight.decisionSec': 40, 'flight.onTimeout': 'skip', 'banish.confirm': 'hold', 'banish.holdMs': 1000 } },
  { id: 'speed', name: 'Speed dating', emoji: '⚡',
    info: 'One 8 s sample from the middle, 6 s to decide. For burning through a big discovery playlist.',
    values: { 'flight.snippets': [{ at: 40, len: 8 }], 'flight.decisionSec': 6, 'flight.onTimeout': 'skip' } },
  { id: 'deep', name: 'Deep listen', emoji: '◎',
    info: 'Three 25 s samples and no time limit: Flight waits for you every time.',
    values: { 'flight.snippets': [{ at: 20, len: 25 }, { at: 55, len: 25 }, { at: 80, len: 25 }], 'flight.decisionSec': 0, 'flight.afterKeep': 'full' } },
  { id: 'thumbs', name: 'Safe thumbs', emoji: '☝',
    info: 'Phone-friendly: long hold to banish, only left/right swipes, larger swipe distance.',
    values: { 'banish.confirm': 'hold', 'banish.holdMs': 1000, 'swipe.up': 'none', 'swipe.down': 'none', 'swipe.threshold': 130 } },
  { id: 'calm', name: 'Calm & quiet', emoji: '☾',
    info: 'No grain, no animation, no buzzing. Easier on battery and eyes.',
    values: { 'ui.motion': 'off', 'ui.grain': 0, 'ui.haptics': false } },
];
