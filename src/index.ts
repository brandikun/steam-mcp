#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { getLibrary, getRecentlyPlayed, getWishlist } from "./tools/library.js";
import { getAppDetails, getAppReviews, searchGames } from "./tools/store.js";
import { recommendFromLibrary, discoverGames } from "./tools/recommend.js";

const apiKey = process.env.STEAM_API_KEY;
if (!apiKey) {
  throw new Error("STEAM_API_KEY environment variable is required");
}

const defaultSteamId = process.env.STEAM_ID;

const server = new Server(
  {
    name: "steam-user-mcp",
    version: "1.0.0",
    description: "Pair with itad-mcp for pricing and opencritic-mcp for critic scores."
  },
  {
    capabilities: {
      tools: {}
    }
  }
);

const getLibrarySchema = z.object({
  steam_id: z.string().optional(),
  sort: z.enum(['playtime', 'recent', 'name']).optional().default('playtime'),
  filter: z.enum(['all', 'unplayed', 'played']).optional().default('all'),
  limit: z.coerce.number().min(1).max(200).optional().default(50)
});

const getRecentlyPlayedSchema = z.object({
  steam_id: z.string().optional()
});

const getWishlistSchema = z.object({
  steam_id: z.string().optional(),
  sort: z.enum(['priority', 'date_added', 'name']).optional().default('priority'),
  limit: z.coerce.number().min(1).max(200).optional().default(50)
});

const getAppDetailsSchema = z.object({
  appid: z.coerce.number(),
  country_code: z.string().optional().default('us')
});

const getAppReviewsSchema = z.object({
  appid: z.coerce.number(),
  filter: z.enum(['all', 'recent', 'positive', 'negative']).optional().default('all')
});

const searchGamesSchema = z.object({
  query: z.string(),
  limit: z.coerce.number().min(1).max(20).optional().default(10)
});

const recommendFromLibrarySchema = z.object({
  steam_id: z.string().optional(),
  tags: z.array(z.string()),
  unplayed_only: z.boolean().optional().default(true),
  limit: z.coerce.number().min(1).max(30).optional().default(10)
});

const discoverGamesSchema = z.object({
  tags: z.array(z.string()),
  steam_id: z.string().optional(),
  max_results: z.coerce.number().min(1).max(50).optional().default(20),
  country_code: z.string().optional().default('us')
});

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_library",
        description: "Retrieve the user's owned Steam game library with playtime statistics. Use to understand what the user owns, identify backlog (unplayed), or check playtime for specific games. Sort by 'recent' to see current obsessions. Filter 'unplayed' for backlog candidates.",
        inputSchema: {
          type: "object",
          properties: {
            steam_id: { type: "string" },
            sort: { type: "string", enum: ["playtime", "recent", "name"] },
            filter: { type: "string", enum: ["all", "unplayed", "played"] },
            limit: { type: "number" }
          }
        }
      },
      {
        name: "get_recently_played",
        description: "Games played in the last 2 weeks — the strongest signal for the user's current mood and taste. Call this before recommend_from_library to understand recent preferences.",
        inputSchema: {
          type: "object",
          properties: {
            steam_id: { type: "string" }
          }
        }
      },
      {
        name: "get_wishlist",
        description: "Retrieve the user's Steam wishlist. Use this to find games the user has already flagged as interesting, then pass the AppIDs to itad-mcp's get_game_prices or get_historical_low to check for deals. This is the most targeted buy-signal workflow.",
        inputSchema: {
          type: "object",
          properties: {
            steam_id: { type: "string" },
            sort: { type: "string", enum: ["priority", "date_added", "name"] },
            limit: { type: "number" }
          }
        }
      },
      {
        name: "get_app_details",
        description: "Full Steam Store metadata for a specific game: description, genres, categories, price, platforms, Metacritic score. Use when evaluating a specific candidate. Pair with get_app_reviews for Steam sentiment and opencritic-mcp for critic scores.",
        inputSchema: {
          type: "object",
          properties: {
            appid: { type: "number" },
            country_code: { type: "string" }
          },
          required: ["appid"]
        }
      },
      {
        name: "get_app_reviews",
        description: "Steam user review sentiment for a game: overall verdict, positive %, and total review count. Use alongside opencritic-mcp critic scores for a complete quality picture.",
        inputSchema: {
          type: "object",
          properties: {
            appid: { type: "number" },
            filter: { type: "string", enum: ["all", "recent", "positive", "negative"] }
          },
          required: ["appid"]
        }
      },
      {
        name: "search_games",
        description: "Resolve a game title to a Steam AppID. Use when you know a game's name but need its AppID for other tools. Returns multiple matches ranked by relevance.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string" },
            limit: { type: "number" }
          },
          required: ["query"]
        }
      },
      {
        name: "recommend_from_library",
        description: "Find games in the user's library that match specified tags/mood. Ideal for backlog recommendations. The LLM should derive tags from the user's mood or preferences (e.g., 'relaxing' -> ['Casual', 'Puzzle', 'Atmospheric']). Returns ranked matches with tag overlap scores.",
        inputSchema: {
          type: "object",
          properties: {
            steam_id: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            unplayed_only: { type: "boolean" },
            limit: { type: "number" }
          },
          required: ["tags"]
        }
      },
      {
        name: "discover_games",
        description: "Find well-reviewed games on Steam matching specific tags that the user does NOT own. Returns AppIDs — pass them to itad-mcp for pricing and deal data. Use when looking for new purchases.",
        inputSchema: {
          type: "object",
          properties: {
            tags: { type: "array", items: { type: "string" } },
            steam_id: { type: "string" },
            max_results: { type: "number" },
            country_code: { type: "string" }
          },
          required: ["tags"]
        }
      }
    ]
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    let result = '';

    switch (request.params.name) {
      case "get_library": {
        const args = getLibrarySchema.parse(request.params.arguments || {});
        const steamId = args.steam_id || defaultSteamId;
        if (!steamId) throw new Error("No Steam ID provided");
        result = await getLibrary(steamId, apiKey, args.sort, args.filter, args.limit);
        break;
      }
      case "get_recently_played": {
        const args = getRecentlyPlayedSchema.parse(request.params.arguments || {});
        const steamId = args.steam_id || defaultSteamId;
        if (!steamId) throw new Error("No Steam ID provided");
        result = await getRecentlyPlayed(steamId, apiKey);
        break;
      }
      case "get_wishlist": {
        const args = getWishlistSchema.parse(request.params.arguments || {});
        const steamId = args.steam_id || defaultSteamId;
        if (!steamId) throw new Error("No Steam ID provided");
        result = await getWishlist(steamId, apiKey, args.sort, args.limit);
        break;
      }
      case "get_app_details": {
        const args = getAppDetailsSchema.parse(request.params.arguments || {});
        result = await getAppDetails(args.appid, args.country_code);
        break;
      }
      case "get_app_reviews": {
        const args = getAppReviewsSchema.parse(request.params.arguments || {});
        result = await getAppReviews(args.appid, args.filter);
        break;
      }
      case "search_games": {
        const args = searchGamesSchema.parse(request.params.arguments || {});
        result = await searchGames(args.query, args.limit);
        break;
      }
      case "recommend_from_library": {
        const args = recommendFromLibrarySchema.parse(request.params.arguments || {});
        const steamId = args.steam_id || defaultSteamId;
        result = await recommendFromLibrary(apiKey, args.tags, steamId, args.unplayed_only, args.limit);
        break;
      }
      case "discover_games": {
        const args = discoverGamesSchema.parse(request.params.arguments || {});
        const steamId = args.steam_id || defaultSteamId;
        result = await discoverGames(args.tags, apiKey, steamId, args.max_results, args.country_code);
        break;
      }
      default:
        throw new Error(`Unknown tool: ${request.params.name}`);
    }

    return {
      content: [{ type: "text", text: result }]
    };
  } catch (error) {
    // Strip API keys from errors
    const rawMessage = error instanceof Error ? error.message : String(error);
    let errorMessage = apiKey ? rawMessage.replaceAll(apiKey, '[REDACTED_API_KEY]') : rawMessage;
    if (defaultSteamId) {
      errorMessage = errorMessage.replaceAll(defaultSteamId, '[REDACTED_STEAM_ID]');
    }
    return {
      content: [{ type: "text", text: `Error: ${errorMessage}` }],
      isError: true
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
