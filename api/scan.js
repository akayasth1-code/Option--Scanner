export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const assets = ['BTC', 'ETH', 'XAUT'];
  const deltaMap = {};
  const bybitMap = {};

  const months = {
    JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
    JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12'
  };

  try {
    // 1. Fetch Delta Exchange India Public Tickers
    const deltaHost = ['api', 'india', 'delta', 'exchange'].join('.');
    const deltaUrl = `https://${deltaHost}/v2/tickers?contract_types=call_options,put_options`;
    const deltaRes = await fetch(deltaUrl);
    const deltaJson = await deltaRes.json();

    if (deltaJson && deltaJson.result) {
      for (const item of deltaJson.result) {
        const parts = item.symbol.split('-');
        if (parts.length !== 4) continue;
        const [cpRaw, asset, strike, ddmmyy] = parts;
        if (!assets.includes(asset)) continue;

        const cp = cpRaw === 'C' ? 'Call' : 'Put';
        const expiry = `20${ddmmyy.slice(4, 6)}-${ddmmyy.slice(2, 4)}-${ddmmyy.slice(0, 2)}`;
        const key = `${asset}_${expiry}_${Number(strike)}_${cp}`;

        const bid = parseFloat(item.quotes?.best_bid || 0);
        const ask = parseFloat(item.quotes?.best_ask || 0);
        const askSize = parseFloat(item.quotes?.ask_size || 0);

        if (ask > 0) {
          deltaMap[key] = { asset, expiry, strike: Number(strike), cp, bid, ask, askSize };
        }
      }
    }

    // 2. Fetch Bybit Public Option Tickers
    const bybitHost = ['api', 'bybit', 'com'].join('.');
    await Promise.all(
      assets.map(async (baseCoin) => {
        const bybitUrl = `https://${bybitHost}/v5/market/tickers?category=option&baseCoin=${baseCoin}`;
        const bybitRes = await fetch(bybitUrl);
        const bybitJson = await bybitRes.json();
        const list = bybitJson?.result?.list || [];

        for (const item of list) {
          const parts = item.symbol.split('-');
          if (parts.length !== 4) continue;
          const [asset, dateStr, strike, cpRaw] = parts;

          const day = dateStr.slice(0, 2).padStart(2, '0');
          const mon = months[dateStr.slice(2, 5).toUpperCase()];
          const yr = dateStr.slice(5, 7);
          if (!mon) continue;

          const expiry = `20${yr}-${mon}-${day}`;
          const cp = cpRaw === 'C' ? 'Call' : 'Put';
          const key = `${asset}_${expiry}_${Number(strike)}_${cp}`;

          const bid = parseFloat(item.bid1Price || 0);
          const ask = parseFloat(item.ask1Price || 0);
          const bidSize = parseFloat(item.bid1Size || 0);

          if (bid > 0) {
            bybitMap[key] = { bid, ask, bidSize };
          }
        }
      })
    );

    // 3. Match Contracts & Calculate Difference
    const rows = [];
    for (const key of Object.keys(deltaMap)) {
      if (!bybitMap[key]) continue;
      const d = deltaMap[key];
      const b = bybitMap[key];

      const diffUsd = b.bid - d.ask;
      const diffPct = (diffUsd / d.ask) * 100;
      const estFees = Math.min(d.ask * 0.125, 4) + Math.min(b.bid * 0.125, 4);
      const netUsd = diffUsd - estFees;

      rows.push({
        asset: d.asset,
        expiry: d.expiry,
        strike: d.strike,
        cp: d.cp,
        deltaBid: d.bid,
        deltaAsk: d.ask,
        deltaAskSize: d.askSize,
        bybitBid: b.bid,
        bybitAsk: b.ask,
        bybitBidSize: b.bidSize,
        diffUsd,
        diffPct,
        netUsd
      });
    }

    res.status(200).json({
      timestamp: new Date().toISOString(),
      matchedCount: rows.length,
      rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
