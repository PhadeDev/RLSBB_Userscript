const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'RLSBB_Userscript.user.js'), 'utf8');
const helpers = [
  'extractReleases', 'extractPendingReleaseInfo', 'segmentParagraphIntoReleases',
  'deriveReleaseName', 'cleanReleaseName', 'looksLikeReleaseName', 'extractReleaseInfo',
  'rapidGatorReleaseFilename', 'mergeDuplicateReleases', 'sizeToMb', 'chooseBestRelease',
  'bestReleaseScore', 'getPrimaryQuality', 'isRapidGatorLink', 'isUsefulSmallExtraLink',
  'anchorToExtra', 'dedupeLinks', 'guessLabelFromUrl', 'detectBadges', 'badgesToTokens',
  'isQualityBadge', 'chipKey', 'cleanText', 'abs'
];
const context = vm.createContext({ URL, location: { href: 'https://post.rlsbb.in/example/' } });
vm.runInContext(helpers.map(name => {
  const start = source.indexOf(`  function ${name}(`);
  const end = source.indexOf('\n  }', start);
  assert(start >= 0 && end > start, name);
  return source.slice(start, end + 4);
}).join('\n'), context);

function element(tagName, textContent, href = '', className = '') {
  return {
    nodeType: 1, tagName, textContent, href, className, dataset: {},
    getAttribute: () => null, matches: selector => selector === 'a[href]' && tagName === 'A',
    querySelectorAll: () => []
  };
}

const text = textContent => ({ nodeType: 3, textContent });
const paragraph = (...childNodes) => ({
  childNodes, textContent: childNodes.map(node => node.textContent).join(''),
  querySelectorAll: () => childNodes.filter(node => node.tagName === 'A')
});
const hostLink = filename => element('A', 'RAPiDGATOR',
  `https://rapidgator.net/file/fixture/${filename}.html`, 'host-rapidgator');
const header = (name, size) =>
  paragraph(text(`Release Name: ${name} Size: ${size} Video: MKV`));
const download = (quality, ...hostLinks) => paragraph(
  element('STRONG', `Download ${quality}:`), text(' '),
  element('A', 'UPLOADY', 'https://uploady.io/fixture'), text(' – '),
  element('A', 'NiTROFLARE', 'https://nitroflare.com/fixture'), text(' – '), ...hostLinks
);
const extract = (...paragraphs) => context.extractReleases({ querySelectorAll: () => paragraphs });

const variants = [
  ['720p', 'H264-JFF', '2.19GB'],
  ['1080p', 'H264-DJT', '4.07GB'],
  ['1080p', 'x264-FS', '8.22GB']
];

function assertAvengersRows(releases) {
  for (const [quality, group, size] of variants) {
    const name = `Avengers.Doomsday.2026.${quality}.HDTS.${group}`;
    const row = releases.find(item => item.name === name);
    assert(row, name);
    assert.equal(row.primaryQuality, quality);
    assert.equal(row.size.replaceAll(' ', ''), size);
    assert(row.rgLinks.find(link => !link.isProtected).href.endsWith(
      `/A.D.2026.${quality}.HDTS.${group}.mkv.html`
    ));
  }
  assert.equal(context.chooseBestRelease(releases).name, 'Avengers.Doomsday.2026.1080p.HDTS.x264-FS');
}

test('the same host labels on different download rows preserve the release and its own link', () => {
  const releases = extract(...variants.flatMap(([quality, group, size]) => [
    header(`Avengers.Doomsday.2026.${quality}.HDTS.${group}`, size),
    download(quality, hostLink(`A.D.2026.${quality}.HDTS.${group}.mkv`))
  ]));
  assert.equal(releases.length, 3);
  assertAvengersRows(releases);
});

test('a 1080p row cannot send an explicitly 720p RapidGator file', () => {
  const [release] = extract(
    header('Example.2026.1080p.WEB.x264', '4GB'),
    download('1080p', hostLink('Example.2026.720p.mkv'), hostLink('Example.2026.1080p.mkv'))
  );
  assert.equal(release.rgLinks.length, 1);
  assert.match(release.rgLinks[0].href, /1080p\.mkv/);
  assert.equal(extract(
    header('Example.2026.1080p.WEB.x264', '4GB'),
    download('1080p', hostLink('Example.2026.720p.mkv'))
  ).length, 0);
});

test('a row without a release heading can use an identifiable RapidGator filename', () => {
  const rows = extract(download('1080p', hostLink('Example.2026.1080p.mkv')));
  assert.equal(rows[0].name, 'Example.2026.1080p.mkv');
  assert.equal(extract(download('1080p', element('A', 'RapidGator', 'https://rapidgator.net/file/opaque'))).length, 0);
});

test('an explicitly named protected release still supplies its manual link', () => {
  const releases = extract(
    header('Example.2026.1080p.WEB.x264', '4GB'),
    download('1080p', element('A', 'RapidGator', 'https://protected.to/f-fixture'))
  );
  assert.equal(releases.length, 1);
  assert.equal(releases[0].rgLinks[0].isProtected, true);
});

test('NAS gets the original IMDb ID alongside a yearless post title', async () => {
  const sent = [];
  const requestContext = vm.createContext({
    URL, Date,
    requestPrismHandoff: async (_destination, method, _path, payload) => {
      if (method === 'POST') {
        sent.push(payload);
        return { job_id: 'a'.repeat(32) };
      }
      return { state: 'complete' };
    }
  });
  for (const name of ['postImdbId', 'sendDownloadThroughTray']) {
    const start = source.indexOf(`function ${name}(`);
    const end = source.indexOf('\n  }', start);
    const asyncPrefix = name === 'sendDownloadThroughTray' ? 'async ' : '';
    vm.runInContext(asyncPrefix + source.slice(start, end + 4), requestContext);
  }
  const imdb = requestContext.postImdbId('https://www.imdb.com/title/tt0180691/');
  assert.equal(imdb, 'tt0180691');
  const url = 'https://rapidgator.net/file/fixture/F.C.1080p.mkv.html';
  await requestContext.sendDownloadThroughTray('nas', url, 'Father.Christmas.1080p', undefined, {}, 'Father Christmas 1080p', imdb);
  await requestContext.sendDownloadThroughTray('local', url, 'Father.Christmas.1080p', undefined, {}, 'Father Christmas 1080p', imdb);
  assert.equal(sent[0].post_title, 'Father Christmas 1080p');
  assert.equal(sent[0].post_imdb_id, 'tt0180691');
  assert.equal(sent[1].post_imdb_id, undefined);
});

if (process.env.PRISM_ARTICLE_PARAGRAPHS) {
  test('the current RLSBB article resolves the three advertised releases', () => {
    const markup = JSON.parse(fs.readFileSync(process.env.PRISM_ARTICLE_PARAGRAPHS, 'utf8'));
    const paragraphs = markup.map(nodes => paragraph(...nodes.map(node => node.tagName ?
      element(node.tagName, node.textContent, node.href, node.className) : text(node.textContent))));
    assertAvengersRows(extract(...paragraphs));
  });
}
