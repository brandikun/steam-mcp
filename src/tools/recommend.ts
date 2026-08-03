import { fetchJson, TTL } from '../client.js';
import { resolvePlayer } from '../util/player.js';
import { resolveTagIds, getItemTags } from '../util/tags.js';
import { GetOwnedGamesResponse, GetItemsResponse } from '../types/steam.js';

export async function recommendFromLibrary(
  apiKey: string,
  tags: string[],
  steamId?: string,
  unplayedOnly: boolean = true,
  limit: number = 10
): Promise<string> {
  if (!steamId) {
    throw new Error('No Steam ID provided');
  }

  const resolvedId = await resolvePlayer(steamId, apiKey);
  const url = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/';
  const data = await fetchJson<GetOwnedGamesResponse>(url, { key: apiKey, steamid: resolvedId, include_appinfo: 1 }, TTL.LIBRARY);

  let games = data?.response?.games || [];
  if (unplayedOnly) {
    games = games.filter((g) => (g.playtime_forever || 0) < 60);
  }

  if (games.length > 200) {
    games.sort((a, b) => (b.rtime_last_played || 0) - (a.rtime_last_played || 0));
    games = games.slice(0, 200);
  }

  const { resolved, unknown } = await resolveTagIds(tags);
  if (resolved.size === 0) {
    return "None of the provided tags were found in the Steam tag list. Try tags like: Roguelike, Action, RPG, Co-op, Puzzle, Atmospheric, Strategy, Simulation, Horror";
  }

  const appids = games.map((g) => g.appid);
  const tagData = await getItemTags(appids);

  const scoredGames = [];
  for (const game of games) {
    const itemTags = tagData.get(game.appid) || [];
    const itemTagIds = new Set(itemTags.map(t => t.tagid));
    
    let matchScore = 0;
    const matchedNames = [];
    
    for (const [name, id] of resolved.entries()) {
      if (itemTagIds.has(id)) {
        matchScore++;
        matchedNames.push(name);
      }
    }

    if (matchScore > 0) {
      scoredGames.push({
        game,
        matchScore,
        matchedNames
      });
    }
  }

  scoredGames.sort((a, b) => {
    if (b.matchScore !== a.matchScore) {
      return b.matchScore - a.matchScore;
    }
    return (a.game.playtime_forever || 0) - (b.game.playtime_forever || 0);
  });

  const topGames = scoredGames.slice(0, Math.min(limit, 30));

  let md = '';
  if (unknown.length > 0) {
    md += `*Note: Could not resolve the following tags: ${unknown.join(', ')}*\n\n`;
  }

  md += `| Name | AppID | Match Score | Tags Matched | Total Hours |\n|---|---|---|---|---|\n`;
  for (const item of topGames) {
    const name = item.game.name || `App ${item.game.appid}`;
    const hours = ((item.game.playtime_forever || 0) / 60).toFixed(1);
    const tagsStr = item.matchedNames.join(', ');
    md += `| ${name} | ${item.game.appid} | ${item.matchScore}/${resolved.size} | ${tagsStr} | ${hours} |\n`;
  }

  md += `\nUse \`get_app_details\` for full metadata, \`get_app_reviews\` for user sentiment, \`opencritic-mcp\` for critic scores.`;
  return md;
}

export async function discoverGames(
  tags: string[],
  apiKey?: string,
  steamId?: string,
  maxResults: number = 20,
  countryCode: string = 'us'
): Promise<string> {
  const { resolved, unknown } = await resolveTagIds(tags);
  if (resolved.size === 0) {
    return "None of the provided tags were found in the Steam tag list. Try tags like: Roguelike, Action, RPG, Co-op, Puzzle, Atmospheric, Strategy, Simulation, Horror";
  }

  const tagIdsToMatch = Array.from(resolved.values());
  const url = 'https://api.steampowered.com/IStoreQueryService/Query/v1/';
  
  const inputJson = {
    query_name: '1',
    sort_by: 'Reviews_DESC',
    page_size: 50,
    cursor: '*',
    context: { language: 'english', country_code: countryCode, steam_realm: 1 },
    data_request: { include_basic_info: true, include_tag_count: 5 },
    filters: {
      type_filters: { include_games: true },
      tagids_must_match: [{ tagids: tagIdsToMatch }]
    }
  };

  const data = await fetchJson<GetItemsResponse>(url, { input_json: JSON.stringify(inputJson) }, TTL.DISCOVER);
  
  if (!data?.response?.store_items) {
    throw new Error(`Unexpected response shape from IStoreQueryService: ${JSON.stringify(data).substring(0, 200)}...`);
  }

  let storeItems = data.response.store_items;

  if (steamId && apiKey) {
    try {
      const resolvedId = await resolvePlayer(steamId, apiKey);
      const ownedUrl = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/';
      const ownedData = await fetchJson<GetOwnedGamesResponse>(ownedUrl, { key: apiKey, steamid: resolvedId }, TTL.LIBRARY);
      const ownedGames = new Set((ownedData?.response?.games || []).map((g) => g.appid));
      
      storeItems = storeItems.filter((item) => item.appid !== undefined && !ownedGames.has(item.appid));
    } catch {
      // Ignore if we can't filter
    }
  }

  storeItems = storeItems.slice(0, Math.min(maxResults, 50));

  let md = '';
  if (unknown.length > 0) {
    md += `*Note: Could not resolve the following tags: ${unknown.join(', ')}*\n\n`;
  }

  md += `| Name | AppID | Top Tags |\n|---|---|---|\n`;
  for (const item of storeItems) {
    const name = item.name || `App ${item.appid}`;
    const topTags = (item.tags || []).map((t) => t.tagid).join(', ');
    md += `| ${name} | ${item.appid} | ${topTags} |\n`;
  }

  md += `\n**Next step**: Pass these AppIDs to itad-mcp's \`get_game_prices\` or \`get_historical_low\` tools for current pricing and deal data.`;
  return md;
}
