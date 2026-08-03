export interface SteamGame {
  appid: number;
  name?: string;
  playtime_forever?: number;
  playtime_2weeks?: number;
  rtime_last_played?: number;
}

export interface GetOwnedGamesResponse {
  response?: {
    game_count?: number;
    games?: SteamGame[];
  };
}

export interface GetRecentlyPlayedGamesResponse {
  response?: {
    total_count?: number;
    games?: SteamGame[];
  };
}

export interface WishlistItem {
  appid: number;
  priority?: number;
  date_added?: number;
}

export interface GetWishlistResponse {
  response?: {
    items?: WishlistItem[];
  };
}

export interface StoreItemTag {
  tagid: number;
  weight: number;
}

export interface StoreItem {
  appid?: number;
  name?: string;
  tags?: StoreItemTag[];
  price_overview?: {
    final_formatted?: string;
    discount_percent?: number;
    initial_formatted?: string;
  };
  is_free?: boolean;
}

export interface GetItemsResponse {
  response?: {
    store_items?: StoreItem[];
  };
}

export interface GetTagListTag {
  tagid: number;
  name: string;
}

export interface GetTagListResponse {
  response?: {
    tags?: GetTagListTag[];
  };
}

export interface ResolveVanityURLResponse {
  response?: {
    success: number;
    steamid?: string;
    message?: string;
  };
}

export interface AppDetails {
  name?: string;
  type?: string;
  release_date?: {
    coming_soon: boolean;
    date: string;
  };
  short_description?: string;
  genres?: Array<{ id: string; description: string }>;
  categories?: Array<{ id: number; description: string }>;
  platforms?: {
    windows?: boolean;
    mac?: boolean;
    linux?: boolean;
  };
  price_overview?: {
    final_formatted?: string;
    discount_percent?: number;
    initial_formatted?: string;
  };
  is_free?: boolean;
  metacritic?: {
    score: number;
    url?: string;
  };
  developers?: string[];
  publishers?: string[];
}

export interface AppDetailsResponse {
  [appid: string]: {
    success: boolean;
    data: AppDetails;
  };
}

export interface SteamReviewsResponse {
  success: number;
  query_summary?: {
    review_score_desc?: string;
    total_positive?: number;
    total_negative?: number;
    total_reviews?: number;
  };
}

export interface SteamSearchResponse {
  items?: Array<{
    id: number;
    name?: string;
    price?: {
      final: number;
    };
  }>;
}
