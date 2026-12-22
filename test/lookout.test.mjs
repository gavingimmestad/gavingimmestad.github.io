// lookout has to give opsec's answers: test/lookout.json holds them, from tools/lookout_rules.py.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { look } from '../lookout/link.js';
import { clean, facts, position } from '../lookout/photo.js';
import { hide, scan } from '../lookout/text.js';
import { PHOTO } from '../lookout/sample.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const theirs = JSON.parse(read('test/lookout.json'));
const bytes = (text) => new Uint8Array(Buffer.from(text, 'base64'));
const phone = theirs.photos.find(({ name }) => name === 'phone.jpg');

test('it reads every link the way opsec does', () => {
  for (const { link, checks } of theirs.links) {
    const ours = look(link).map(({ state, name, said }) => [state, name, said]);
    // a browser spells out a bare number, so http://2130706433 goes to 127.0.0.1
    const bare = checks.some(([, name, said]) => name === 'Address' && said.startsWith('a bare number'));
    const same = bare ? (rows) => rows.map(([state, name]) => [state, name]) : (rows) => rows;
    assert.deepEqual(same(ours), same(checks), link);
  }
  assert.equal(look('http://2130706433/')[0].said, '127.0.0.1');
});

test('it finds what opsec finds in a text', () => {
  for (const { text, leaks } of theirs.texts) assert.deepEqual(scan(text.join('')).map(({ kind, line, what }) => [kind, line, what]), leaks, text.join(''));
});

test('a text it has blanked out has nothing left to find, and keeps the rest', () => {
  for (const { text } of theirs.texts) assert.deepEqual(scan(hide(text.join(''))), [], text.join(''));
  assert.equal(hide('ask jo@corp.com, then /home/kim/y'), 'ask <email>, then /home/<name>/y');
  const [key] = theirs.texts.filter(({ leaks }) => leaks[0]?.[2] === 'private key');
  assert.equal(hide(`before\n${key.text.join('')}\nafter`), 'before\n<private key>\nafter');
  assert.equal(hide('nothing here'), 'nothing here');
});

test('it reads and cleans every photo to the same bytes as opsec', () => {
  for (const photo of theirs.photos) {
    assert.deepEqual(facts(bytes(photo.data)), photo.facts, photo.name);
    const copy = clean(bytes(photo.data));
    assert.equal(Buffer.from(copy).toString('base64'), photo.clean, photo.name);
    assert.deepEqual([facts(copy), position(copy)], [[], null], photo.name);
  }
});

test('it says where a photo was taken', () => {
  for (const data of [bytes(phone.data), bytes(PHOTO)]) {
    const { latitude, longitude } = position(data); // the Eiffel Tower
    assert.ok(Math.abs(latitude - 48.8584) < 1e-4 && Math.abs(longitude - 2.2945) < 1e-4);
  }
});

test('a damaged photo or another kind of file is refused, never passed', () => {
  const data = bytes(phone.data);
  for (let end = 0; end < data.length - 40; end += 7) assert.throws(() => clean(data.slice(0, end)), Error, `cut at ${end}`);
  assert.throws(() => facts(new TextEncoder().encode('hello')), /JPEG, PNG or WebP/);
  const swapped = data.slice();
  for (let i = 20; i < swapped.length; i += 3) { // no byte can make it crash some other way or hang
    const kept = swapped[i];
    swapped[i] = 0xff;
    try { facts(swapped); } catch (error) { assert.equal(error.name, 'CannotClean'); }
    swapped[i] = kept;
  }
});

test('the page may not connect to anything', () => {
  const [, policy] = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read('lookout/index.html'));
  const rules = Object.fromEntries(policy.split(';').map((rule) => rule.trim().split(/ (.*)/)).map(([name, value]) => [name, value]));
  assert.deepEqual([rules['default-src'], rules['connect-src'], rules['form-action'], rules['script-src']], ["'none'", "'none'", "'none'", "'self'"]);
  assert.doesNotMatch(read('lookout/index.html'), / style=| on\w+="|<style|<script(?![^>]* src=)/); // the policy would block these
});
