import { fetchJson, TTL } from '../client.js';
import { AppDetailsResponse, SteamReviewsResponse, SteamSearchResponse } from '../types/steam.js';

export async function getAppDetails(appid: number, countryCode: string = 'us'): Promise<string> {
  const url = 'https://store.steampowered.com/api/appdetails';
  const data = await fetchJson<AppDetailsResponse>(url, { appids: appid, cc: countryCode, l: 'english' }, TTL.APP_DETAILS);

  const appData = data?.[String(appid)];
  if (!appData || !appData.success) {
    throw new Error(`Failed to get app details for AppID ${appid}`);
  }

  const d = appData.data;
  const name = d.name || 'Unknown';
  const type = d.type || 'Unknown';
  const releaseDate = d.release_date?.date || 'Unknown';
  
  let desc = d.short_description || '';
  if (desc.length > 300) {
    desc = desc.substring(0, 297) + '...';
  }

  const genres = (d.genres || []).map((g) => g.description).join(', ') || 'None';
  const categories = (d.categories || []).map((c) => c.description).join(', ') || 'None';
  
  const platforms = Object.entries(d.platforms || {})
    .filter(([_, v]) => v)
    .map(([k]) => k)
    .join(', ');

  let priceStr = 'Free / Unknown';
  if (d.price_overview) {
    priceStr = `${d.price_overview.final_formatted}`;
    if (d.price_overview.discount_percent && d.price_overview.discount_percent > 0) {
      priceStr += ` (-${d.price_overview.discount_percent}% from ${d.price_overview.initial_formatted})`;
    }
  } else if (d.is_free) {
    priceStr = 'Free';
  }

  const metacritic = d.metacritic?.score ? `${d.metacritic.score}` : 'None';
  const devs = (d.developers || []).join(', ') || 'Unknown';
  const pubs = (d.publishers || []).join(', ') || 'Unknown';

  let md = `**Name:** ${name}\n`;
  md += `**Type:** ${type}\n`;
  md += `**Release Date:** ${releaseDate}\n`;
  md += `**Developers:** ${devs} | **Publishers:** ${pubs}\n`;
  md += `**Price:** ${priceStr}\n`;
  md += `**Platforms:** ${platforms}\n`;
  md += `**Metacritic:** ${metacritic}\n\n`;
  md += `**Genres:** ${genres}\n`;
  md += `**Categories:** ${categories}\n\n`;
  md += `**Description:** ${desc}\n\n`;
  md += `*(Note: Steam community tags are fetched separately via recommend tools)*`;

  return md;
}

export async function getAppReviews(appid: number, filter: 'all' | 'recent' | 'positive' | 'negative' = 'all'): Promise<string> {
  const url = `https://store.steampowered.com/appreviews/${appid}`;
  const params: Record<string, string | number | boolean | undefined> = {
    json: 1,
    language: 'all',
    review_type: filter === 'recent' ? 'all' : (filter === 'positive' || filter === 'negative' ? filter : 'all'),
    purchase_type: 'all',
    num_per_page: 0
  };

  if (filter === 'recent') {
    params.filter = 'recent';
    params.day_range = 30;
  }

  const data = await fetchJson<SteamReviewsResponse>(url, params, TTL.REVIEWS);
  const summary = data?.query_summary;

  if (!summary) {
    throw new Error('Could not parse review summary from Steam API.');
  }

  const desc = summary.review_score_desc || 'Unknown';
  const totalPos = summary.total_positive || 0;
  const totalNeg = summary.total_negative || 0;
  const total = summary.total_reviews || 0;
  
  let pct = '0';
  if (total > 0) {
    pct = ((totalPos / total) * 100).toFixed(0);
  }

  let md = `**Review Summary for App ${appid}**\n\n`;
  md += `- **Verdict:** ${desc}\n`;
  md += `- **Positive:** ${pct}% (${totalPos} positive / ${totalNeg} negative)\n`;
  md += `- **Total Reviews:** ${total}\n\n`;
  md += `*Detailed critic scores are available via opencritic-mcp.*`;

  return md;
}

export async function searchGames(query: string, limit: number = 10): Promise<string> {
  const url = 'https://store.steampowered.com/api/storesearch/';
  const data = await fetchJson<SteamSearchResponse>(url, { term: query, l: 'english', cc: 'us' }, TTL.SEARCH);

  const items = data?.items || [];
  if (items.length === 0) {
    return `No results found for "${query}".`;
  }

  const numLimit = Math.min(limit, 20);
  let md = `| Name | AppID | Price |\n|---|---|---|\n`;

  for (let i = 0; i < Math.min(items.length, numLimit); i++) {
    const item = items[i];
    let price = 'Unknown';
    if (item.price) {
      price = `$${(item.price.final / 100).toFixed(2)}`;
    }
    md += `| ${item.name || 'Unknown'} | ${item.id} | ${price} |\n`;
  }

  return md;
}
