const fetch = require('node-fetch');
async function test() {
    try {
        const res = await fetch('https://droughtmonitor.unl.edu/data/json/current_US.json');
        console.log(res.status);
    } catch(e) {
        console.error(e);
    }
}
test();
