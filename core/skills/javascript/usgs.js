import usgsConfig from '../../../../../hydrolang/modules/data/datasources/usgs.js';

export async function run(payload) {
  // payload should contain things like { site: '05454500', startDT: '2020-01-01', endDT: '2020-01-07' }
  const site = payload.site || '05454500';
  
  // Base URL from the HydroLang config
  const baseUrl = usgsConfig['instant-values'].endpoint;
  
  // Construct URL
  const url = `${baseUrl}?format=json&sites=${site}`;
  
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`USGS API returned status ${response.status}`);
    }
    const data = await response.json();
    return {
      status: "success",
      source: "HydroLang USGS Module",
      fetchedUrl: url,
      data: data
    };
  } catch (error) {
    return {
      status: "error",
      message: error.message
    };
  }
}
