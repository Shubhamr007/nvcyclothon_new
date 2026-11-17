import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/features/cyclothon/eventPublic.css', import.meta.url), 'utf8');
function declarations(selector) {
  const starts = [...css.matchAll(/(?:^|\n)([^\n{]+) \{([^}]+)\}/g)].filter((match) => match[1] === selector);
  assert(starts.length, `Missing palette: ${selector}`);
  const body = starts.at(-1)[2];
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})/gi)].map((match) => [match[1], match[2]]));
}
function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((c) => parseInt(c, 16) / 255).map((c) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
}
function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
}
for (const theme of ['light', 'dark']) {
  const palette = declarations(theme === 'light' ? '.participant-home' : '.participant-home[data-event-theme="dark"]');
  test(`${theme}: primary, supporting and accent text meet AA on canvas and cards`, () => {
    for (const foreground of ['--event-ink', '--event-muted', '--event-blue', '--event-coral']) {
      for (const background of ['--event-bg', '--event-panel']) {
        const ratio = contrast(palette[foreground], palette[background]);
        assert(ratio >= 4.5, `${theme} ${foreground} on ${background}: ${ratio.toFixed(2)}:1`);
      }
    }
  });
  test(`${theme}: every category accent remains readable on its card and tinted button`, () => {
    for (const category of ['blue', 'coral', 'green', 'violet']) {
      const selector = `${theme === 'dark' ? '.participant-home[data-event-theme="dark"] ' : '.participant-home '}.event-category-${category}`;
      const colors = declarations(selector);
      for (const background of [palette['--event-panel'], colors['--category-wash']]) {
        const ratio = contrast(colors['--category-ink'], background);
        assert(ratio >= 4.5, `${theme} ${category}: ${ratio.toFixed(2)}:1`);
      }
    }
  });
}
test('blue primary action keeps white text readable', () => {
  assert(contrast('#ffffff', '#0067b8') >= 4.5);
});
test('dark promotional panels and inset light cards retain readable accents', () => {
  const contrastPanel = declarations('.participant-home .event-contrast');
  for (const key of ['--event-ink', '--event-muted', '--event-blue', '--event-coral']) assert(contrast(contrastPanel[key], '#101e36') >= 4.5);
  const inset = declarations('.participant-home .event-contrast .event-panel');
  for (const key of ['--event-ink', '--event-muted', '--event-blue', '--event-coral']) assert(contrast(inset[key], '#ffffff') >= 4.5);
  assert(contrast('#14213d', '#d9ff78') >= 4.5);
});
