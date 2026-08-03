import { fetchJson, postJsonEncoded, TTL } from '../client.js';
import { resolvePlayer } from '../util/player.js';
import { GetOwnedGamesResponse, GetRecentlyPlayedGamesResponse, GetWishlistResponse, GetItemsResponse } from '../types/steam.js';

export async function getLibrary(steamId: string, apiKey: string, sort: 'playtime' | 'recent' | 'name' = 'playtime', filter: 'all' | 'unplayed' | 'played' = 'all', limit: number = 50): Promise<string> {
  const resolvedId = await resolvePlayer(steamId, apiKey);
  const url = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/';
  const data = await fetchJson<GetOwnedGamesResponse>(url, { key: apiKey, steamid: resolvedId, include_appinfo: 1, include_played_free_games: 1 }, TTL.LIBRARY);

  let games = data?.response?.games || [];
  const totalGames = data?.response?.game_count || games.length;
  
  let totalHours = 0;
  for (const g of games) {
    totalHours += (g.playtime_forever || 0) / 60;
  }

  if (filter === 'unplayed') {
    games = games.filter((g) => (g.playtime_forever || 0) < 60);
  } else if (filter === 'played') {
    games = games.filter((g) => (g.playtime_forever || 0) >= 60);
  }

  if (sort === 'playtime') {
    games.sort((a, b) => (b.playtime_forever || 0) - (a.playtime_forever || 0));
  } else if (sort === 'recent') {
    games = games.filter((g) => (g.playtime_2weeks || 0) > 0);
    games.sort((a, b) => (b.playtime_2weeks || 0) - (a.playtime_2weeks || 0));
  } else if (sort === 'name') {
    games.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  games = games.slice(0, Math.min(limit, 200));

  let md = `**Summary:** Total games owned: ${totalGames} | Total hours across library: ${totalHours.toFixed(1)}\n\n`;
  const showRecent = sort === 'recent' || games.some((g) => (g.playtime_2weeks || 0) > 0);
  
  if (showRecent) {
    md += `| Name | AppID | Total Hours | Last 2 Weeks |\n|---|---|---|---|\n`;
  } else {
    md += `| Name | AppID | Total Hours |\n|---|---|---|\n`;
  }

  for (const g of games) {
    const hours = ((g.playtime_forever || 0) / 60).toFixed(1);
    const name = g.name || `App ${g.appid}`;
    if (showRecent) {
      const recent = ((g.playtime_2weeks || 0) / 60).toFixed(1);
      md += `| ${name} | ${g.appid} | ${hours} | ${recent} |\n`;
    } else {
      md += `| ${name} | ${g.appid} | ${hours} |\n`;
    }
  }

  return md;
}

export async function getRecentlyPlayed(steamId: string, apiKey: string): Promise<string> {
  const resolvedId = await resolvePlayer(steamId, apiKey);
  const url = 'https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v1/';
  const data = await fetchJson<GetRecentlyPlayedGamesResponse>(url, { key: apiKey, steamid: resolvedId }, TTL.RECENTLY_PLAYED);

  const games = data?.response?.games || [];
  if (games.length === 0) {
    return 'No games played in the last 2 weeks.';
  }

  let md = `| Name | AppID | Recent Hours | Total Hours |\n|---|---|---|---|\n`;
  for (const g of games) {
    const recent = ((g.playtime_2weeks || 0) / 60).toFixed(1);
    const total = ((g.playtime_forever || 0) / 60).toFixed(1);
    const name = g.name || `App ${g.appid}`;
    md += `| ${name} | ${g.appid} | ${recent} | ${total} |\n`;
  }
  return md;
}

export async function getWishlist(steamId: string, apiKey: string, sort: 'priority' | 'date_added' | 'name' = 'priority', limit: number = 50): Promise<string> {
  const resolvedId = await resolvePlayer(steamId, apiKey);
  const url = 'https://api.steampowered.com/IWishlistService/GetWishlist/v1/';
  const data = await fetchJson<GetWishlistResponse>(url, { key: apiKey, steamid: resolvedId }, TTL.WISHLIST);

  const items = data?.response?.items || [];
  if (items.length === 0) {
    return 'Your wishlist appears to be empty, or your Steam profile wishlist is set to private.';
  }

  const limitItems = items.slice(0, Math.min(limit, 200));
  const appids = limitItems.map((i) => i.appid);

  // Fetch basic info for names
  const storeUrl = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
  const appInfoMap = new Map<number, string>();
  
  for (let i = 0; i < appids.length; i += 50) {
    const chunk = appids.slice(i, i + 50);
    const inputJson = {
      ids: chunk.map(id => ({ appid: id })),
      context: { language: 'english', country_code: 'US', steam_realm: 1 },
      data_request: { include_basic_info: true }
    };
    
    const infoData = await postJsonEncoded<GetItemsResponse>(storeUrl, {}, inputJson, TTL.WISHLIST);
    if (infoData?.response?.store_items) {
      for (const item of infoData.response.store_items) {
        if (item.appid && item.name) {
          appInfoMap.set(item.appid, item.name);
        }
      }
    }
  }

  const enrichedItems = limitItems.map((item) => ({
    ...item,
    name: appInfoMap.get(item.appid) || `App ${item.appid}`
  }));

  if (sort === 'priority') {
    enrichedItems.sort((a, b) => (a.priority ?? Number.MAX_SAFE_INTEGER) - (b.priority ?? Number.MAX_SAFE_INTEGER));
  } else if (sort === 'date_added') {
    enrichedItems.sort((a, b) => (b.date_added || 0) - (a.date_added || 0));
  } else if (sort === 'name') {
    enrichedItems.sort((a, b) => a.name.localeCompare(b.name));
  }

  let md = `| Name | AppID | Priority | Date Added |\n|---|---|---|---|\n`;
  for (const item of enrichedItems) {
    const dateAdded = item.date_added ? new Date(item.date_added * 1000).toISOString().split('T')[0] : 'Unknown';
    md += `| ${item.name} | ${item.appid} | ${item.priority !== undefined ? item.priority : '-'} | ${dateAdded} |\n`;
  }
  md += `\n**Next step**: Pass AppIDs to itad-mcp's \`get_game_prices\` or \`get_historical_low\` to check for current deals and all-time lows.`;

  return md;
}
