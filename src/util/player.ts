import { fetchJson, TTL } from '../client.js';
import { ResolveVanityURLResponse } from '../types/steam.js';

export async function resolvePlayer(input: string, apiKey: string): Promise<string> {
  const steamId64Regex = /^7656119[0-9]{10}$/;
  if (steamId64Regex.test(input)) {
    return input;
  }

  let vanityName = input;
  try {
    const urlObj = new URL(input);
    if (urlObj.hostname.includes('steamcommunity.com')) {
      const match = urlObj.pathname.match(/\/id\/([^/]+)/);
      if (match) {
        vanityName = match[1];
      } else {
         const profileMatch = urlObj.pathname.match(/\/profiles\/(\d+)/);
         if (profileMatch && steamId64Regex.test(profileMatch[1])) {
             return profileMatch[1];
         }
      }
    }
  } catch {
    // Not a URL, treat as vanity name directly
  }

  const url = 'https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/';
  const data = await fetchJson<ResolveVanityURLResponse>(url, { key: apiKey, vanityurl: vanityName }, TTL.PLAYER);

  if (data?.response?.success === 1 && data.response.steamid) {
    return data.response.steamid;
  }

  throw new Error(`Could not resolve Steam ID for: ${input}. Vanity URL not found or invalid format.`);
}
