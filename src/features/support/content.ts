/**
 * Help content. Everything here describes INTENDED behaviour of a product in development.
 * Items marked `proposed` are not confirmed specifications.
 */

export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'proposed'; text: string }
  | { kind: 'link'; label: string; href: string };

export interface Article {
  id: string;
  title: string;
  subtitle: string;
  blocks: Block[];
}

export const ARTICLES: Article[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    subtitle: 'Pair, connect and take a first tour',
    blocks: [
      {
        kind: 'p',
        text: 'Infono headphones have two independent volume channels: Environment (the world around you, picked up by the headphones’ microphones) and Music (audio from your phone or another device).',
      },
      { kind: 'h', text: 'First steps' },
      {
        kind: 'list',
        items: [
          'Open Devices and make sure your headphones show as Connected.',
          'On Home, set Environment and Music volume with the two sliders — or the two physical dials.',
          'Pick a listening preset on the Presets page, then fine-tune it.',
          'Save your own combination with Create Preset.',
        ],
      },
      { kind: 'link', label: 'Open Devices', href: '/devices' },
      {
        kind: 'proposed',
        text: 'This build runs with simulated headphones. Pairing steps for the real product (button sequence, LED colours) will be documented once hardware is final.',
      },
    ],
  },
  {
    id: 'features',
    title: 'Features & Controls',
    subtitle: 'Volume channels, dials, ANC, effects and presets',
    blocks: [
      { kind: 'h', text: 'Two dials' },
      {
        kind: 'p',
        text: 'The left dial always controls environment volume and the right dial always controls music volume. This cannot be swapped. Single and double presses are customisable in Settings › Dial Controls.',
      },
      {
        kind: 'list',
        items: [
          'Left single press: mute/unmute environment (default)',
          'Left double press: toggle ANC (default)',
          'Right single press: mute/unmute music (default)',
          'Right double press: play/pause (default)',
        ],
      },
      { kind: 'h', text: 'Active Noise Cancellation' },
      { kind: 'p', text: 'Use the ANC chip on Home or a dial press to switch noise cancellation on or off.' },
      { kind: 'h', text: 'Audio effects' },
      {
        kind: 'p',
        text: 'Equalizer, pitch shift, stereo panning, reverb, compression and noise gate can be set separately for the Environment and Music channels. Background noise adds a steady ambient sound.',
      },
      { kind: 'h', text: 'Presets' },
      {
        kind: 'p',
        text: 'A preset stores both volumes, ANC and every effect. When you change something, Home shows “Unsaved changes” so you can save or discard.',
      },
      {
        kind: 'proposed',
        text: 'Effect processing is intended to run on the headphones’ own DSP. Exact parameter ranges may change with the final chipset.',
      },
    ],
  },
  {
    id: 'updates',
    title: 'Firmware & App Updates',
    subtitle: 'Keeping your headphones and app current',
    blocks: [
      {
        kind: 'p',
        text: 'Go to Settings › Firmware Update to check for headphone updates. Keep the headphones connected, nearby and above 30% battery during an update.',
      },
      { kind: 'p', text: 'The app itself is updated through the App Store or Google Play.' },
      { kind: 'link', label: 'Open Firmware Update', href: '/settings/firmware' },
      { kind: 'proposed', text: 'Firmware updates in this build are simulated. The real update mechanism depends on the chosen chipset.' },
    ],
  },
  {
    id: 'warranty',
    title: 'Warranty & Returns',
    subtitle: 'Status of warranty information',
    blocks: [
      { kind: 'p', text: 'Infono headphones are not on sale yet, so no warranty or returns policy has been published.' },
      {
        kind: 'p',
        text: 'Warranty terms, the returns process and region-specific consumer rights will be published by Infono before launch. Nothing in this app should be read as a warranty commitment.',
      },
    ],
  },
  {
    id: 'manual',
    title: 'User Manual',
    subtitle: 'Quick reference for every screen',
    blocks: [
      { kind: 'h', text: 'Home' },
      {
        kind: 'p',
        text: 'Connection and battery status, Environment and Music volume (tap the icon to mute), ANC, playback, Audio Effects and the active preset.',
      },
      { kind: 'h', text: 'Presets' },
      {
        kind: 'p',
        text: 'Tap a preset to apply it. Use ••• to save current settings into it, rename, duplicate, reorder, restore (built-in) or delete (custom). Preset Manager shows everything in one list.',
      },
      { kind: 'h', text: 'Devices' },
      {
        kind: 'p',
        text: 'Connect, disconnect, rename or forget your headphones. Manage paired phones and computers, multipoint (two at once) and connection priority.',
      },
      { kind: 'h', text: 'Settings' },
      {
        kind: 'list',
        items: [
          'General — language, information, reset',
          'Dial Controls — press actions, locks, sensitivity, dial tester',
          'Hearing & Safety — volume limits, parental PIN',
          'Power & Battery — auto-off, charging limit, alerts',
          'Headphone Preferences — startup, voice prompts, lights',
          'Firmware Update',
        ],
      },
      { kind: 'h', text: 'Support' },
      { kind: 'p', text: 'Tap the headset icon at the top right of any main page.' },
    ],
  },
  {
    id: 'connection',
    title: 'Connection Help',
    subtitle: 'Multipoint, priority and switching devices',
    blocks: [
      {
        kind: 'p',
        text: 'With Multipoint on, two devices can be connected for audio at the same time. When a third connects, the device lowest in Connection Priority is disconnected.',
      },
      {
        kind: 'p',
        text: 'To switch audio to another connected device, open it in Devices › Paired Devices and choose “Make active audio source”.',
      },
      {
        kind: 'p',
        text: 'If your headphones disconnect, the app keeps your settings and restores them automatically when they reconnect.',
      },
      { kind: 'link', label: 'Run the connection troubleshooter', href: '/support/troubleshoot/connection' },
    ],
  },
];

// ───────────────────────── Troubleshooting flows ─────────────────────────

export type FlowAction =
  | { type: 'next'; to: string }
  | { type: 'navigate'; href: string }
  | { type: 'reconnect' }
  | { type: 'resetEffects' }
  | { type: 'unlockDials' }
  | { type: 'done'; resolved: boolean };

export interface FlowStep {
  id: string;
  title: string;
  body: string;
  options: { label: string; action: FlowAction; primary?: boolean }[];
}

export interface Flow {
  id: string;
  title: string;
  subtitle: string;
  steps: FlowStep[];
}

const solved = { label: 'That fixed it', action: { type: 'done', resolved: true } as FlowAction, primary: true };
const notSolved = (to: string) => ({ label: 'Still not working', action: { type: 'next', to } as FlowAction });

export const FLOWS: Flow[] = [
  {
    id: 'connection',
    title: 'Connection issues',
    subtitle: 'Headphones won’t connect or keep dropping',
    steps: [
      {
        id: 'start',
        title: 'Are the headphones on and nearby?',
        body: 'Keep them within a few metres of your phone and make sure they are charged.',
        options: [
          { label: 'Yes', action: { type: 'next', to: 'reconnect' }, primary: true },
          { label: 'Battery may be empty', action: { type: 'next', to: 'charge' } },
        ],
      },
      {
        id: 'charge',
        title: 'Charge the headphones',
        body: 'Connect the charger for a few minutes, then try again. Battery level is shown on Home and in Devices.',
        options: [solved, notSolved('reconnect')],
      },
      {
        id: 'reconnect',
        title: 'Reconnect from the app',
        body: 'Tap Reconnect below. Your last settings are restored automatically once connected.',
        options: [{ label: 'Reconnect now', action: { type: 'reconnect' }, primary: true }, solved, notSolved('sources')],
      },
      {
        id: 'sources',
        title: 'Check other devices',
        body: 'If two devices are already connected, a third may take over. Review Paired Devices and Connection Priority.',
        options: [{ label: 'Open Devices', action: { type: 'navigate', href: '/devices' } }, solved, notSolved('forget')],
      },
      {
        id: 'forget',
        title: 'Forget and pair again',
        body: 'In Devices, tap Forget on the headphones, then Pair headphones. Presets and app settings are kept.',
        options: [
          { label: 'Open Devices', action: { type: 'navigate', href: '/devices' } },
          solved,
          { label: 'Still not working', action: { type: 'done', resolved: false } },
        ],
      },
    ],
  },
  {
    id: 'dials',
    title: 'Unresponsive dials',
    subtitle: 'Rotating or pressing does nothing',
    steps: [
      {
        id: 'start',
        title: 'Are the dials locked?',
        body: 'Dial locks block rotation, presses or both. Locks never affect the app controls.',
        options: [
          { label: 'Unlock both dials', action: { type: 'unlockDials' }, primary: true },
          { label: 'Open Dial Controls', action: { type: 'navigate', href: '/settings/dials' } },
          notSolved('limit'),
        ],
      },
      {
        id: 'limit',
        title: 'Volume limit reached?',
        body: 'If a dial stops at a certain level, a Hearing & Safety limit may be capping it.',
        options: [{ label: 'Open Hearing & Safety', action: { type: 'navigate', href: '/settings/safety' } }, solved, notSolved('action')],
      },
      {
        id: 'action',
        title: 'Check the press action',
        body: 'A press set to “No action” does nothing by design. Use the dial tester to try each gesture.',
        options: [
          { label: 'Open Dial Controls', action: { type: 'navigate', href: '/settings/dials' } },
          solved,
          { label: 'Still not working', action: { type: 'done', resolved: false } },
        ],
      },
    ],
  },
  {
    id: 'audio',
    title: 'Unexpected audio settings',
    subtitle: 'Sound is muffled, shifted or strange',
    steps: [
      {
        id: 'start',
        title: 'Check the active preset',
        body: 'A preset like Sensory Comfort or Relax changes EQ and dynamics. Switch to Default to compare.',
        options: [{ label: 'Open Presets', action: { type: 'navigate', href: '/presets' } }, solved, notSolved('effects')],
      },
      {
        id: 'effects',
        title: 'Reset audio effects',
        body: 'This switches off every effect on both channels. Volumes and ANC are kept.',
        options: [{ label: 'Reset effects now', action: { type: 'resetEffects' }, primary: true }, solved, notSolved('mute')],
      },
      {
        id: 'mute',
        title: 'Is a channel muted?',
        body: 'A muted channel shows “Muted” on Home. Tap its icon or press its dial to unmute. Check that ANC is set the way you want.',
        options: [
          { label: 'Go to Home', action: { type: 'navigate', href: '/' } },
          solved,
          { label: 'Still not working', action: { type: 'done', resolved: false } },
        ],
      },
    ],
  },
  {
    id: 'battery',
    title: 'Battery issues',
    subtitle: 'Drains fast, won’t charge fully',
    steps: [
      {
        id: 'start',
        title: 'Stops charging before 100%?',
        body: 'A charging limit may be set to protect the battery.',
        options: [{ label: 'Open Power & Battery', action: { type: 'navigate', href: '/settings/power' } }, solved, notSolved('drain')],
      },
      {
        id: 'drain',
        title: 'Draining quickly?',
        body: 'Try Battery optimization, a shorter automatic power-off timer, or turn off features you don’t need. ANC and effects use more power.',
        options: [
          { label: 'Open Power & Battery', action: { type: 'navigate', href: '/settings/power' } },
          solved,
          { label: 'Still not working', action: { type: 'done', resolved: false } },
        ],
      },
    ],
  },
  {
    id: 'reset',
    title: 'Resetting headphones',
    subtitle: 'Restore defaults or erase everything',
    steps: [
      {
        id: 'start',
        title: 'What do you want to reset?',
        body: 'Restore default settings keeps your presets. Factory reset erases presets, settings and parental controls.',
        options: [
          { label: 'Restore default settings', action: { type: 'navigate', href: '/settings/general' }, primary: true },
          { label: 'Factory reset', action: { type: 'navigate', href: '/settings/general' } },
          { label: 'Only reset audio effects', action: { type: 'next', to: 'effects' } },
        ],
      },
      {
        id: 'effects',
        title: 'Reset audio effects',
        body: 'Switches every effect off on both channels.',
        options: [{ label: 'Reset effects now', action: { type: 'resetEffects' }, primary: true }, solved],
      },
    ],
  },
];
