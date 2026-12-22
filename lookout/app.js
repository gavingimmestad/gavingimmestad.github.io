// The page: three boxes, and what the three checks say about what's in them.
import { look } from './link.js';
import { clean, facts, kind, position } from './photo.js';
import { PHOTO } from './sample.js';
import { hide, scan } from './text.js';
import { show } from './view.js';

const $ = (id) => document.getElementById(id);

// --- a link

const LINKS = [
  ['A fake PayPal', 'https://www.paypal.com.secure-login.ru/signin?utm_source=mail'],
  ['A lookalike letter', 'https://www.xn--80ak6aa92e.com/'],
  ['One in disguise', 'https://google.com@203.0.113.9/invoice.pdf.exe'],
  ['Wrapped by Google', 'https://www.google.com/url?q=https%3A%2F%2Fpaypa1.com%2Flogin&sa=D'],
  ['An honest one', 'https://www.nytimes.com/section/business?utm_source=newsletter&fbclid=abc'],
];
const readLink = () => show($('link-out'), $('url').value.trim() ? look($('url').value) : []);
$('url').addEventListener('input', readLink);
for (const [name, link] of LINKS) {
  const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: name });
  chip.addEventListener('click', () => { $('url').value = link; readLink(); });
  $('links').append(chip);
}
$('url').value = LINKS[0][1];
readLink();

// --- a photo

const ENDINGS = { jpeg: 'jpg', png: 'png', webp: 'webp' };
const urls = [];
const address = (data, type) => { urls.push(URL.createObjectURL(new Blob([data], { type: `image/${type}` }))); return urls.at(-1); };

function readPhoto(data, name) {
  urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
  $('shot').hidden = false;
  $('save').hidden = true;
  $('preview').hidden = true;
  let type;
  try {
    type = kind(data);
    const said = facts(data);
    const at = position(data);
    show($('photo-out'), said.length ? said.map((fact) => {
      const [what, ...rest] = fact.split(': ');
      if (fact === 'GPS position') return { state: 'bad', name: 'Where', said: at ? `${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)}. Anyone can put that in a map` : 'its GPS position' };
      return { state: 'look', name: rest.length ? what[0].toUpperCase() + what.slice(1) : 'Also', said: rest.join(': ') || fact };
    }) : [{ state: 'ok', name: 'Clean', said: 'it says nothing beyond what it shows' }]);
    Object.assign($('preview'), { src: address(data, type), hidden: false });
    if (said.length) Object.assign($('save'), { href: address(clean(data), type), download: `${name.replace(/\.\w+$/, '')}.clean.${ENDINGS[type]}`, hidden: false });
  } catch (error) {
    if (error.name !== 'CannotClean') throw error;
    show($('photo-out'), [{ state: 'bad', name: 'Not checked', said: error.message }]);
  }
}
const open = async (file) => { if (file) readPhoto(new Uint8Array(await file.arrayBuffer()), file.name); };
$('file').addEventListener('change', () => open($('file').files[0]));
$('sample').addEventListener('click', () => { $('file').value = ''; readPhoto(Uint8Array.from(atob(PHOTO), (c) => c.charCodeAt(0)), 'example.jpg'); });
// a photo dropped beside the box would otherwise open in place of the page
addEventListener('dragover', (event) => { event.preventDefault(); $('drop').classList.toggle('over', $('drop').contains(event.target)); });
addEventListener('drop', (event) => { event.preventDefault(); $('drop').classList.remove('over'); open(event.dataTransfer.files[0]); });

// --- a text. The made-up key is in pieces, or GitHub would take it for a real one.

$('words').value = `# deploy settings
DB_HOST=db.internal
DB_PASSWORD=${'correct-horse-7'}
GITHUB_TOKEN=${['gh', 'p_', 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dF3gH5'].join('')}

Traceback (most recent call last):
  File "C:\\Users\\samsample\\app\\main.py", line 12
ask sam.sample@corp.com if it still fails
`;
const readText = () => {
  const found = scan($('words').value).sort((a, b) => a.start - b.start);
  $('copy').disabled = !found.length;
  $('copied').textContent = '';
  show($('text-out'), found.length ? found.map(({ kind: sort, line, what }) => ({ state: sort === 'secret' ? 'bad' : 'look', name: `Line ${line}`, said: what }))
    : $('words').value.trim() ? [{ state: 'ok', name: 'Clean', said: 'none of the patterns match' }] : []);
};
$('words').addEventListener('input', readText);
$('wipe').addEventListener('click', () => { $('words').value = ''; readText(); $('words').focus(); });
$('copy').addEventListener('click', async () => {
  const safe = hide($('words').value);
  try { await navigator.clipboard.writeText(safe); $('copied').textContent = 'Copied'; } catch {
    $('words').value = safe; // no clipboard: put it where it can be copied by hand
    readText();
    $('copied').textContent = "Your browser wouldn't copy it, so it's in the box";
  }
});
readText();
