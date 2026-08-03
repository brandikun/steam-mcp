import { fetchJson, postJsonEncoded, TTL } from '../client.js';
import { GetTagListResponse, GetItemsResponse, GetRecentlyPlayedGamesResponse, GetOwnedGamesResponse, SteamGame, StoreItemTag } from '../types/steam.js';

export async function getTagNameMap(): Promise<Map<number, string>> {
  const url = 'https://api.steampowered.com/IStoreService/GetTagList/v1/';
  const data = await fetchJson<GetTagListResponse>(url, { language: 'english' }, TTL.TAG_MAP);
  
  const map = new Map<number, string>();
  if (data?.response?.tags) {
    for (const tag of data.response.tags) {
      if (tag.tagid && tag.name) {
        map.set(tag.tagid, tag.name);
      }
    }
  }
  return map;
}

export async function resolveTagIds(tagNames: string[]): Promise<{ resolved: Map<string, number>; unknown: string[] }> {
  const map = await getTagNameMap();
  const resolved = new Map<string, number>();
  const unknown: string[] = [];

  for (const name of tagNames) {
    const lowerName = name.toLowerCase();
    
    // Exact match
    let foundId: number | undefined;
    for (const [id, tagName] of map.entries()) {
      if (tagName.toLowerCase() === lowerName) {
        foundId = id;
        break;
      }
    }
    
    // StartsWith
    if (!foundId) {
      for (const [id, tagName] of map.entries()) {
        if (tagName.toLowerCase().startsWith(lowerName)) {
          foundId = id;
          break;
        }
      }
    }
    
    // Includes
    if (!foundId) {
      for (const [id, tagName] of map.entries()) {
        if (tagName.toLowerCase().includes(lowerName)) {
          foundId = id;
          break;
        }
      }
    }

    if (foundId !== undefined) {
      resolved.set(name, foundId);
    } else {
      unknown.push(name);
    }
  }

  return { resolved, unknown };
}

export async function getItemTags(appids: number[]): Promise<Map<number, StoreItemTag[]>> {
  const result = new Map<number, StoreItemTag[]>();
  const url = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';

  // Chunk by 50
  for (let i = 0; i < appids.length; i += 50) {
    const chunk = appids.slice(i, i + 50);
    const inputJson = {
      ids: chunk.map(id => ({ appid: id })),
      context: { language: 'english', country_code: 'US', steam_realm: 1 },
      data_request: { include_tag_count: 20 }
    };
    
    const data = await postJsonEncoded<GetItemsResponse>(url, {}, inputJson, TTL.TAGS);
    if (data?.response?.store_items) {
      for (const item of data.response.store_items) {
        if (item.appid && item.tags) {
          result.set(item.appid, item.tags);
        }
      }
    }
  }

  return result;
}

export async function buildTasteProfile(steamId: string, apiKey: string): Promise<{ tagIds: number[]; tagNames: string[]; seedGames: string[] }> {
  // Try to fetch recent games first
  let appsToAnalyze: SteamGame[] = [];
  try {
      const recentUrl = 'https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v1/';
      const recentData = await fetchJson<GetRecentlyPlayedGamesResponse>(recentUrl, { key: apiKey, steamid: steamId }, TTL.RECENTLY_PLAYED);
      if (recentData?.response?.games) {
          appsToAnalyze = [...recentData.response.games];
      }
  } catch {
      // Ignore
  }

  if (appsToAnalyze.length < 12) {
      const ownedUrl = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/';
      const ownedData = await fetchJson<GetOwnedGamesResponse>(ownedUrl, { key: apiKey, steamid: steamId, include_appinfo: 1 }, TTL.LIBRARY);
      if (ownedData?.response?.games) {
          const ownedGames = ownedData.response.games.sort((a, b) => (b.playtime_forever || 0) - (a.playtime_forever || 0));
          for (const game of ownedGames) {
              if (appsToAnalyze.length >= 12) break;
              if (!appsToAnalyze.find(a => a.appid === game.appid)) {
                  appsToAnalyze.push(game);
              }
          }
      }
  }

  const validApps = appsToAnalyze.filter(g => {
      const name = g.name || '';
      return !/\b(beta|playtest|demo|test)\b/i.test(name);
  }).slice(0, 12);

  const seedGames = validApps.map(g => g.name || `App ${g.appid}`);
  const tagWeights = new Map<number, number>();
  
  if (validApps.length > 0) {
      const appIds = validApps.map(g => g.appid);
      const tagData = await getItemTags(appIds);
      
      for (const [, tags] of tagData.entries()) {
          for (const tag of tags) {
              tagWeights.set(tag.tagid, (tagWeights.get(tag.tagid) || 0) + tag.weight);
          }
      }
  }

  const topTags = Array.from(tagWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(entry => entry[0]);

  const map = await getTagNameMap();
  const tagNames = topTags.map(id => map.get(id) || `Tag ${id}`);

  return { tagIds: topTags, tagNames, seedGames };
}
