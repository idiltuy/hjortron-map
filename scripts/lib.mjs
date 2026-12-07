// Shared bits for the data scripts.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const OUT = fileURLToPath(new URL("../public/data", import.meta.url));
fs.mkdirSync(OUT, { recursive: true });

// GADM level-1 gid number → county name (same table as the prototype)
export const GID = {1:"Blekinge",2:"Dalarna",3:"Gävleborg",4:"Gotland",5:"Halland",6:"Jämtland",7:"Jönköping",8:"Kalmar",9:"Kronoberg",10:"Norrbotten",11:"Örebro",12:"Östergötland",13:"Skåne",14:"Södermanland",15:"Stockholm",16:"Uppsala",17:"Värmland",18:"Västerbotten",19:"Västernorrland",20:"Västmanland",21:"Västra Götaland"};

export const UA = "hjortron-map/1.0 (+https://github.com/; forage map build script)";

export async function getJSON(url, { tries = 3, headers = {} } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, ...headers } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise(res => setTimeout(res, 1000 * i));
    }
  }
}

export const readJSON = p => JSON.parse(fs.readFileSync(p, "utf8"));
export const writeJSON = (p, o) => fs.writeFileSync(p, JSON.stringify(o));

export const haversine = (a, b) => {
  const R = 6371, r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
