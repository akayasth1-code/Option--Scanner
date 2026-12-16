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

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept': 'application/json'
  };

  try {
    const deltaHost = ['api', 'india', 'delta', 'exchange'].join('.');
    const deltaUrl = `https://${deltaHost}/v2/tickers`;
    const deltaRes = await fetch(deltaUrl, { headers });
    const deltaJson = await deltaRes.json();
    const list = deltaJson?.result || [];

    for (const item of list) {
      if (!item.symbol) continue;
      const parts = item.symbol.split('-');
      if (parts.length !== 4) continue;
      const [cpRaw, asset, strike, ddmmyy] = parts;
      if ((cpRaw !== 'C' && cpRaw !== 'P') || !assets.includes(asset)) continue;

      const cp = cpRaw === 'C' ? 'Call' : 'Put';
      const expiry = `20${ddmmyy.slice(4, 6)}-${ddmmyy.slice(2, 4)}-${ddmmyy.slice(0, 2)}`;
      const key = `${asset}_${expiry}_${Number(strike)}_${cp}`;

      const bid = parseFloat(item.quotes?.best_bid || 0);
      const ask = parseFloat(item.quotes?.best_ask || 0);
      const askSize = parseFloat(item.quotes?.ask_size || 0);

      if (ask > 0 || bid > 0) {
        deltaMap[key] = { asset, expiry, strike: Number(strike), cp, bid, ask, askSize };
      }
    }
  } catch (e) {}

  const bybitHost = ['api', 'bybit', 'com'].join('.');
  for (const baseCoin of assets) {
    try {
      const bybitUrl = `https://${bybitHost}/v5/market/tickers?category=option&baseCoin=${baseCoin}`;
      const bybitRes = await fetch(bybitUrl, { headers });
      const bybitJson = await bybitRes.json();
      const list = bybitJson?.result?.list || [];

      for (const item of list) {
        if (!item.symbol) continue;
        // Handles both BTC-17DEC26-55000-P and BTC-17DEC26-55000-P-USDT
        const parts = item.symbol.split('-');
        if (parts.length < 4) continue;
        const [asset, dateStr, strike, cpRaw] = parts;

        const match = dateStr.match(/^(\d{1,2})([A-Z]{3})(\d{2})$/i);
        if (!match) continue;
        const day = match[1].padStart(2, '0');
        const mon = months[match[2].toUpperCase()];
        const yr = match[3];
        if (!mon) continue;

        const expiry = `20${yr}-${mon}-${day}`;
        const cp = cpRaw === 'C' ? 'Call' : 'Put';
        const key = `${asset}_${expiry}_${Number(strike)}_${cp}`;

        const bid = parseFloat(item.bid1Price || 0);
        const ask = parseFloat(item.ask1Price || 0);
        const bidSize = parseFloat(item.bid1Size || 0);

        if (bid > 0 || ask > 0) {
          bybitMap[key] = { bid, ask, bidSize };
        }
      }
    } catch (e) {}
  }

  const rows = [];
  for (const key of Object.keys(deltaMap)) {
    if (!bybitMap[key]) continue;
    const d = deltaMap[key];
    const b = bybitMap[key];
    if (d.ask <= 0 || b.bid <= 0) continue;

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
            }
