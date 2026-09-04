import fetch from 'node-fetch';
async function testUrls() {
    const urls = [
        'https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Monitor_Current/FeatureServer/0/query?where=1%3D1&outFields=DM&returnGeometry=true&f=geojson',
        'https://services.arcgis.com/q7zPNeKmTWeh7Aor/arcgis/rest/services/USDM_Current/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson'
    ];
    for (const u of urls) {
        try {
            const res = await fetch(u);
            if (res.ok) {
                const data = await res.json();
                console.log('SUCCESS:', u.substring(0, 50));
                console.log('Features count:', data.features ? data.features.length : 0);
            } else {
                console.log('FAILED:', u.substring(0, 50), res.status);
            }
        } catch (e) {
            console.log('ERROR:', u.substring(0, 50), e.message);
        }
    }
}
testUrls();
