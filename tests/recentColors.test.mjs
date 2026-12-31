import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    RECENT_COLORS_KEY, RECENT_COLORS_MAX, pushRecentColor, loadRecentColors, rememberRecentColor, normaliseRecentColor, hexDigits,
    recentColorsNow, watchRecentColors,
} from '../src/utils/recentColors.js';

const memoryStorage = () => {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
};
const throwingStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

test('recent colours: newest first, deduped, capped at 8, normalised', () => {
    let list = [];
    for (let i = 0; i < 10; i += 1) list = pushRecentColor(list, `#00000${i}`.slice(0, 7).padEnd(7, '0'));
    assert.equal(list.length, RECENT_COLORS_MAX);
    list = pushRecentColor(['#AAAAAA', '#BBBBBB'], 'bbbbbb');
    assert.deepEqual(list, ['#BBBBBB', '#AAAAAA']);
    assert.equal(normaliseRecentColor('transparent'), null);
    assert.deepEqual(pushRecentColor(['#AAAAAA'], 'transparent'), ['#AAAAAA']);
});

test('recent colours persist per device and survive broken storage', () => {
    const s = memoryStorage();
    rememberRecentColor('#123456', s);
    rememberRecentColor('#abcdef', s);
    assert.deepEqual(loadRecentColors(s), ['#ABCDEF', '#123456']);
    assert.deepEqual(JSON.parse(s.getItem(RECENT_COLORS_KEY)), ['#ABCDEF', '#123456']);
    s.setItem(RECENT_COLORS_KEY, '{not json');
    assert.deepEqual(loadRecentColors(s), []);
    assert.deepEqual(loadRecentColors(throwingStorage), []);
    assert.deepEqual(rememberRecentColor('#111111', throwingStorage), ['#111111']);
});

test('the shared picker records and shows recent colours', () => {
    const src = readFileSync(new URL('../src/components/CompactColorPicker.jsx', import.meta.url), 'utf8');
    assert.match(src, /loadRecentColors\(\)/);
    assert.match(src, /noteRecent\(hex\)/);
    assert.match(src, /noteRecent\(state\.latest\[0\]\)/);
    assert.match(src, /data-recent-colors="true"/);
});

test('the hex box keeps the hex digits of what was typed or pasted', () => {
    assert.equal(hexDigits('#112299'), '112299');
    assert.equal(hexDigits('zz12'), '12');
    assert.equal(hexDigits('1122334455'), '112233');
    assert.equal(hexDigits(null), '');
    const picker = readFileSync(new URL('../src/components/CompactColorPicker.jsx', import.meta.url), 'utf8');
    assert.match(picker, /const val = hexDigits\(e\.target\.value\)/);
});

test('one visit to the picker leaves one recent colour, and every row hears of it', () => {
    const s = memoryStorage();
    let told = 0;
    const stop = watchRecentColors(() => { told += 1; });
    rememberRecentColor('#AAAAAA', s);
    rememberRecentColor('#BBBBBB', s);
    // Still trying shades: the second of this visit takes the first one's place.
    assert.deepEqual(rememberRecentColor('#CCCCCC', s, { instead: '#BBBBBB' }), ['#CCCCCC', '#AAAAAA']);
    assert.equal(recentColorsNow(), recentColorsNow(), 'the same list until it changes');
    assert.deepEqual(recentColorsNow(), ['#CCCCCC', '#AAAAAA']);
    assert.equal(told, 3);
    stop();
    rememberRecentColor('#DDDDDD', s);
    assert.equal(told, 3);
});

test('wherever a color is chosen there is a way to any color (owner 2026-12-31)', () => {
    const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
    for (const path of ['StickyNoteHost', 'HyperlinkDialog', 'SignatureCard', 'MeasureEditPopover']) {
        assert.match(read(`components/${path}.jsx`), /<AnyColorSwatch/, path);
    }
    for (const path of ['StickyNoteSheet', 'HyperlinkSheet', 'SignatureSheet', 'MeasureEditSheet']) {
        const sheet = read(`mobile/${path}.jsx`);
        assert.match(sheet, /<SheetColorPicker/, path);
        // Every row of set colors on the sheet ends in the picker.
        const rows = sheet.match(/<Sheet(PlainSwatches|SwatchRow)[\s\S]*?\/>/g) || [];
        assert.ok(rows.length && rows.every((row) => /onCustom=/.test(row)), path);
    }
});
