/**
 * Quick GDACS RSS Fetch & Parse
 */
import fetch from 'node-fetch';

async function fetchGdacs() {
  const res = await fetch('https://www.gdacs.org/xml/rss.xml');
  const xml = await res.text();
  
  const items = [];
  const regex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const block = match[1];
    const title = (block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) || block.match(/<title>(.*?)<\/title>/) || [])[1] || '';
    const desc = (block.match(/<description><!\[CDATA\[(.*?)\]\]><\/description>/) || block.match(/<description>(.*?)<\/description>/) || [])[1] || '';
    const link = (block.match(/<link>(.*?)<\/link>/) || [])[1] || '';
    const pubDate = (block.match(/<pubDate>(.*?)<\/pubDate>/) || [])[1] || '';
    const lat = parseFloat((block.match(/<geo:Point>\s*<geo:lat>(.*?)<\/geo:lat>/) || block.match(/<geo:lat>(.*?)<\/geo:lat>/) || [])[1]);
    const lon = parseFloat((block.match(/<geo:Point>\s*<geo:long>(.*?)<\/geo:long>/) || block.match(/<geo:long>(.*?)<\/geo:long>/) || [])[1]);
    const type = (block.match(/<gdacs:eventtype>(.*?)<\/gdacs:eventtype>/) || [])[1] || '';
    const severity = (block.match(/<gdacs:alertlevel>(.*?)<\/gdacs:alertlevel>/) || [])[1] || '';
    const score = (block.match(/<gdacs:severity value="(.*?)"/) || block.match(/<gdacs:severity>(.*?)<\/gdacs:severity>/) || [])[1] || '';

    if (!isNaN(lat) && !isNaN(lon)) {
      items.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { title, description: desc, link, pubDate, eventType: type, severity, score }
      });
    }
  }

  const geojson = { type: 'FeatureCollection', features: items };
  console.log('Parsed items:', items.length);
  console.log(JSON.stringify(geojson.features.slice(0, 2), null, 2));
}

fetchGdacs();
