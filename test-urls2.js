import fetch from 'node-fetch';
async function testUrls() {
    const urls = [
        'https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Monitor_Current/FeatureServer/0/query?where=1%3D1&outFields=DM&returnGeometry=true&f=geojson&outSR=4326',
        'https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Monitor_Current/FeatureServer/0/query?where=1=1&f=geojson'
    ];
    for (const u of urls) {
        try {
            const res = await fetch(u);
            console.log(u.substring(10, 50), res.status);
            if (res.ok) {
                const data = await res.json();
                console.log('Features count:', data.features ? data.features.length : 0);
            }
        } catch (e) {
            console.log('ERROR:', e.message);
        }
    }
}
testUrls();
