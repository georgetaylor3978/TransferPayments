/* fetch_data.js — Run with:  node fetch_data.js
   Downloads all Transfer Payments records from the Open Canada API
   and writes data.json for the dashboard.                          */

const https = require('https');
const fs = require('fs');

const RESOURCE = 'f942e312-df08-4f05-8fba-8b37b2a688db';
const LIMIT = 1000;
const OUT_FILE = 'data.json';
const MAX_RETRIES = 5;

function getOnce(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(
            url,
            {
                agent: false,
                timeout: 30000,
                headers: {
                    'User-Agent': 'TransferPayments-Dashboard/1.0',
                    'Connection': 'close'
                }
            },
            res => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    return reject(new Error(`HTTP ${res.statusCode} from API`));
                }
                let body = '';
                res.on('data', c => body += c);
                res.on('end', () => {
                    try { resolve(JSON.parse(body)); }
                    catch (e) { reject(new Error('JSON parse error')); }
                });
            }
        );
        req.on('timeout', () => {
            req.destroy(new Error('Request timed out'));
        });
        req.on('error', reject);
    });
}

async function get(url) {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            return await getOnce(url);
        } catch (err) {
            if (attempt === MAX_RETRIES) throw err;
            const delayMs = 500 * Math.pow(2, attempt - 1);
            console.warn(`  ! Attempt ${attempt} failed (${err.message}), retrying in ${delayMs}ms…`);
            await new Promise(r => setTimeout(r, delayMs));
        }
    }
}

(async () => {
    let offset = 0, total = Infinity;
    const rows = [];

    while (offset < total) {
        const url = `https://ouvert.canada.ca/data/api/3/action/datastore_search?resource_id=${RESOURCE}&limit=${LIMIT}&offset=${offset}`;
        console.log(`Fetching offset ${offset}…`);
        const json = await get(url);
        if (!json.success || !json.result) throw new Error('API returned failure');
        total = json.result.total;
        const batch = Array.isArray(json.result.records) ? json.result.records : [];
        if (batch.length === 0) break;
        rows.push(...batch);
        offset += batch.length;
        console.log(`  → got ${rows.length} / ${total}`);
    }

    // Transform
    const records = rows.map(r => {
        const m = String(r.fy_ef || '').match(/(\d{4})\s*-\s*(\d{2})/);
        let year;
        if (m) {
            const base = Math.floor(parseInt(m[1], 10) / 100) * 100;
            year = base + parseInt(m[2], 10);
        } else {
            year = 0;
        }
        return {
            year,
            department: r.org_name,
            program: r.description,
            type: r.type,
            amount: parseFloat(r.expenditures) || 0
        };
    });

    fs.writeFileSync(OUT_FILE, JSON.stringify(records));
    console.log(`✓ Wrote ${records.length} records to ${OUT_FILE} (${(fs.statSync(OUT_FILE).size / 1024 / 1024).toFixed(1)} MB)`);
})();
