import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type {
  SeasonDTO,
  AdoptRequest,
  BuyPackResponse,
  BuyResponse,
  CatalogDTO,
  ChallengesDTO,
  ClothingSlot,
  CollectPayResponse,
  Color,
  FinishGameRequest,
  FarmFieldDTO,
  FarmListingDTO,
  FinishGameResponse,
  NeighborHomeDTO,
  GamesDTO,
  HouseDTO,
  Home,
  MoveHomeResponse,
  InventoryEntryDTO,
  JobsDTO,
  Item,
  LoginRequest,
  Minigame,
  PetDTO,
  RegisterRequest,
  RoomDTO,
  RoomType,
  SaveRoomRequest,
  Species,
  StartGameResponse,
  TriviaAnswerRequest,
  TriviaAnswerResponse,
  UserDTO,
  FriendActionResponse,
  FriendsDTO,
  ParkPlayerDTO,
  VisitHomeDTO,
  GarageDTO,
  GiftResponse,
  GiftsDTO,
  MailboxDTO,
  SendGiftRequest,
  TradeDTO,
  TradeOfferRequest,
  TradeResponse,
  TradesDTO,
  SendMailRequest,
  SpinResponse,
  ThemePack,
  TreatResponse,
  Vehicle,
  WheelDTO,
  BonusClaimResponse,
  Birthday,
} from '@kk/shared';
import { api } from './client.ts';

export const queryKeys = {
  me: ['me'] as const,
  catalog: ['catalog'] as const,
  pets: ['pets'] as const,
  pet: (id: string) => ['pets', id] as const,
  inventory: ['inventory'] as const,
  house: ['house'] as const,
  games: ['games'] as const,
  challenges: ['challenges'] as const,
  park: ['park'] as const,
  neighborhood: ['neighborhood'] as const,
  garage: ['garage'] as const,
  mail: ['mail'] as const,
  wheel: ['wheel'] as const,
  season: ['season'] as const,
  jobs: ['jobs'] as const,
  friends: ['friends'] as const,
  gifts: ['gifts'] as const,
  trades: ['trades'] as const,
  farm: ['farm'] as const,
};

// ---- session ----

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => (await api.get<{ user: UserDTO | null }>('/api/auth/me')).user,
    staleTime: 30_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) => api.post<{ user: UserDTO }>('/api/auth/login', body),
    onSuccess: ({ user }) => qc.setQueryData(queryKeys.me, user),
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RegisterRequest) => api.post<{ user: UserDTO }>('/api/auth/register', body),
    onSuccess: ({ user }) => qc.setQueryData(queryKeys.me, user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/api/auth/logout'),
    onSettled: () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'catalog' });
      qc.setQueryData(queryKeys.me, null);
    },
  });
}

/** Keeps the coin badge in sync after anything that returns a new balance. */
export function useSetCoins() {
  const qc = useQueryClient();
  return (coins: number) => qc.setQueryData<UserDTO | null>(queryKeys.me, (me) => (me ? { ...me, coins } : me));
}

// ---- catalog ----

export function useCatalog() {
  return useQuery({
    queryKey: queryKeys.catalog,
    queryFn: () => api.get<CatalogDTO>('/api/catalog'),
    staleTime: Infinity,
  });
}

export interface CatalogLookup extends CatalogDTO {
  item: (id: string) => Item | undefined;
  speciesById: (id: string) => Species | undefined;
  color: (id: string) => Color | undefined;
  roomType: (id: string) => RoomType | undefined;
  home: (id: string) => Home | undefined;
  minigame: (id: string) => Minigame | undefined;
  vehicle: (id: string) => Vehicle | undefined;
  /** The theme set an item belongs to, if any. */
  themeOf: (itemId: string) => ThemePack | undefined;
}

/** The catalog plus id lookups. Undefined until loaded. */
export function useCatalogLookup(): CatalogLookup | undefined {
  const { data } = useCatalog();
  return useMemo(() => {
    if (!data) return undefined;
    const items = new Map(data.items.map((i) => [i.id, i]));
    const species = new Map(data.species.map((s) => [s.id, s]));
    const colors = new Map(data.colors.map((c) => [c.id, c]));
    const rooms = new Map(data.rooms.map((r) => [r.id, r]));
    const homes = new Map(data.homes.map((h) => [h.id, h]));
    const games = new Map(data.minigames.map((g) => [g.id, g]));
    const vehicles = new Map(data.vehicles.map((v) => [v.id, v]));
    const themes = new Map(data.themes.flatMap((t) => t.itemIds.map((id) => [id, t] as const)));
    return {
      ...data,
      item: (id) => items.get(id),
      speciesById: (id) => species.get(id),
      color: (id) => colors.get(id),
      roomType: (id) => rooms.get(id),
      home: (id) => homes.get(id),
      minigame: (id) => games.get(id),
      vehicle: (id) => vehicles.get(id),
      themeOf: (itemId) => themes.get(itemId),
    };
  }, [data]);
}

// ---- pets ----

export function usePets() {
  return useQuery({
    queryKey: queryKeys.pets,
    queryFn: async () => (await api.get<{ pets: PetDTO[] }>('/api/pets')).pets,
  });
}

/** Pets at home, and pets out working a shift from the Job Office. */
export function useHomePets() {
  const { data } = usePets();
  return useMemo(
    () => ({ pets: data?.filter((p) => !p.job), atWork: data?.filter((p) => p.job) ?? [] }),
    [data],
  );
}

export function usePet(petId: string) {
  return useQuery({
    queryKey: queryKeys.pet(petId),
    queryFn: async () => (await api.get<{ pet: PetDTO }>(`/api/pets/${encodeURIComponent(petId)}`)).pet,
  });
}

export function useAdopt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: AdoptRequest) => (await api.post<{ pet: PetDTO }>('/api/pets', body)).pet,
    onSuccess: (pet) => {
      qc.setQueryData(queryKeys.pet(pet.id), pet);
      void qc.invalidateQueries({ queryKey: queryKeys.pets, exact: true });
    },
  });
}

export type CareAction = 'feed' | 'play' | 'rest';

/** Puts an updated pet into both the single-pet and the pet-list caches. */
function storePet(qc: QueryClient, pet: PetDTO) {
  qc.setQueryData(queryKeys.pet(pet.id), pet);
  qc.setQueryData<PetDTO[]>(queryKeys.pets, (list) => list?.map((p) => (p.id === pet.id ? pet : p)));
}

export function useCare(petId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ action, itemId }: { action: CareAction; itemId: string }) =>
      (await api.post<{ pet: PetDTO }>(`/api/pets/${encodeURIComponent(petId)}/${action}`, { itemId })).pet,
    onSuccess: (pet) => {
      storePet(qc, pet);
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}

/** Like useCare, but the pet is chosen per call (the Bag's Feed/Play buttons). */
export function useCareFor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ petId, action, itemId }: { petId: string; action: CareAction; itemId: string }) =>
      (await api.post<{ pet: PetDTO }>(`/api/pets/${encodeURIComponent(petId)}/${action}`, { itemId })).pet,
    onSuccess: (pet) => {
      storePet(qc, pet);
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}

/** The doctor's office: the server decides what it costs (free if you can't afford it). */
export function useTreat() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (petId: string) => api.post<TreatResponse>(`/api/pets/${encodeURIComponent(petId)}/treat`),
    onSuccess: ({ pet, coins }) => {
      storePet(qc, pet);
      setCoins(coins);
    },
  });
}

// ---- Job Office ----

export function useJobs() {
  return useQuery({ queryKey: queryKeys.jobs, queryFn: () => api.get<JobsDTO>('/api/jobs') });
}

/** Send a pet to work, pick it up (the server pays), or bring it home early (no pay). */
export function useJobActions() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  const path = (petId: string, action: string) => `/api/pets/${encodeURIComponent(petId)}/${action}`;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.jobs });
    void qc.invalidateQueries({ queryKey: queryKeys.pets });
  };
  return {
    start: useMutation({
      mutationFn: ({ petId, jobId }: { petId: string; jobId: string }) =>
        api.post<{ pet: PetDTO; jobs: JobsDTO }>(path(petId, 'job'), { jobId }),
      onSuccess: ({ pet, jobs }) => {
        storePet(qc, pet);
        qc.setQueryData(queryKeys.jobs, jobs);
      },
      onError: refresh,
    }),
    collect: useMutation({
      mutationFn: (petId: string) => api.post<CollectPayResponse>(path(petId, 'job/collect')),
      onSuccess: ({ pet, coins, jobs }) => {
        storePet(qc, pet);
        setCoins(coins);
        qc.setQueryData(queryKeys.jobs, jobs);
        void qc.invalidateQueries({ queryKey: queryKeys.challenges });
      },
      onError: refresh,
    }),
    quit: useMutation({
      mutationFn: (petId: string) => api.post<{ pet: PetDTO }>(path(petId, 'job/quit')),
      onSuccess: ({ pet }) => storePet(qc, pet),
      onError: refresh,
    }),
  };
}

/** House-only actions: use a piece of furniture, or a quick cuddle. */
export function usePetHouseActions(petId: string) {
  const qc = useQueryClient();
  const path = (action: string) => `/api/pets/${encodeURIComponent(petId)}/${action}`;
  return {
    furniture: useMutation({
      mutationFn: async (itemId: string) => (await api.post<{ pet: PetDTO }>(path('activity'), { itemId })).pet,
      onSuccess: (pet) => storePet(qc, pet),
    }),
    cuddle: useMutation({
      mutationFn: async () => (await api.post<{ pet: PetDTO }>(path('cuddle'))).pet,
      onSuccess: (pet) => storePet(qc, pet),
    }),
  };
}

// ---- inventory & shop ----

export function useInventory() {
  return useQuery({
    queryKey: queryKeys.inventory,
    queryFn: async () => (await api.get<{ items: InventoryEntryDTO[] }>('/api/inventory')).items,
  });
}

/** itemId -> quantity owned. */
export function useOwnedCounts() {
  const { data } = useInventory();
  return useMemo(() => new Map((data ?? []).map((e) => [e.itemId, e.quantity])), [data]);
}

// ---- wardrobe ----

export function useWardrobe(petId: string) {
  const qc = useQueryClient();
  const onSuccess = (pet: PetDTO) => {
    storePet(qc, pet);
    void qc.invalidateQueries({ queryKey: queryKeys.inventory });
  };
  const path = (action: string) => `/api/pets/${encodeURIComponent(petId)}/${action}`;
  return {
    wear: useMutation({
      mutationFn: async (itemId: string) => (await api.post<{ pet: PetDTO }>(path('wear'), { itemId })).pet,
      onSuccess,
    }),
    takeOff: useMutation({
      mutationFn: async (slot: ClothingSlot) => (await api.post<{ pet: PetDTO }>(path('take-off'), { slot })).pet,
      onSuccess,
    }),
  };
}

// ---- house ----

export function useHouse() {
  return useQuery({
    queryKey: queryKeys.house,
    queryFn: () => api.get<HouseDTO>('/api/house'),
  });
}

/**
 * The first closet placed in your home (pets can only change clothes when there is one),
 * null if there isn't one, or undefined while loading.
 */
export function usePlacedCloset(): string | null | undefined {
  const { data: house } = useHouse();
  const catalog = useCatalogLookup();
  if (!house || !catalog) return undefined;
  for (const room of house.rooms) {
    for (const p of room.placements) {
      const item = catalog.item(p.itemId);
      if (item?.category === 'furniture' && item.closet) return item.id;
    }
  }
  return null;
}

/** Buy a home at the Real Estate Office (and move in), or move to one you own. Both pack up the furniture. */
export function useMoveHome() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: ({ homeId, buy }: { homeId: string; buy: boolean }) =>
      buy
        ? api.post<MoveHomeResponse>(`/api/homes/${encodeURIComponent(homeId)}/buy`)
        : api.put<MoveHomeResponse>('/api/house/home', { homeId }),
    onSuccess: (result) => {
      setCoins(result.coins);
      void qc.invalidateQueries({ queryKey: queryKeys.house });
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
      void qc.invalidateQueries({ queryKey: queryKeys.neighborhood });
    },
  });
}

export function useParkPlayers() {
  return useQuery({
    queryKey: queryKeys.park,
    queryFn: async () => (await api.get<{ players: ParkPlayerDTO[] }>('/api/park')).players,
  });
}

/** Everyone's home, in lot order (see town/map.ts). */
export function useNeighborhood() {
  return useQuery({
    queryKey: queryKeys.neighborhood,
    queryFn: async () => (await api.get<{ homes: NeighborHomeDTO[] }>('/api/neighborhood')).homes,
  });
}

export function useVisitHome(userId: string) {
  return useQuery({
    queryKey: [...queryKeys.park, userId],
    queryFn: () => api.get<VisitHomeDTO>(`/api/park/${encodeURIComponent(userId)}`),
    enabled: !!userId,
  });
}

export function useFriends() {
  return useQuery({
    queryKey: queryKeys.friends,
    queryFn: () => api.get<FriendsDTO>('/api/friends'),
    refetchInterval: 60_000,
  });
}

/** add = ask (or say yes if they asked you), accept = say yes, remove = say no / take back / unfriend. */
export function useFriendAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ action, userId }: { action: 'add' | 'accept' | 'remove'; userId: string }) => {
      const path = `/api/friends/${encodeURIComponent(userId)}`;
      return action === 'remove'
        ? api.del<FriendActionResponse>(path)
        : api.post<FriendActionResponse>(action === 'accept' ? `${path}/accept` : path);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.friends });
      void qc.invalidateQueries({ queryKey: queryKeys.park });
    },
  });
}

export function useGarage() {
  return useQuery({ queryKey: queryKeys.garage, queryFn: () => api.get<GarageDTO>('/api/garage') });
}

export function useBuyVehicle() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (vehicleId: string) => api.post<GarageDTO>(`/api/garage/${encodeURIComponent(vehicleId)}/buy`),
    onSuccess: (garage) => {
      qc.setQueryData(queryKeys.garage, garage);
      setCoins(garage.coins);
      void qc.invalidateQueries({ queryKey: queryKeys.park });
    },
  });
}

export function useChooseVehicle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vehicleId: string | null) => api.put<GarageDTO>('/api/garage/active', { vehicleId }),
    onSuccess: (garage) => qc.setQueryData(queryKeys.garage, garage),
  });
}

/** Mail, refreshed every minute so the nav badge notices new notes. */
export function useMail() {
  return useQuery({
    queryKey: queryKeys.mail,
    queryFn: () => api.get<MailboxDTO>('/api/mail'),
    refetchInterval: 60_000,
  });
}

export function useSendMail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SendMailRequest) => api.post('/api/mail', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.mail }),
  });
}

export function useMarkMailRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.put(`/api/mail/${encodeURIComponent(id)}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.mail }),
  });
}

/** Gifts, refreshed every minute so the nav badge notices new ones. */
export function useGifts() {
  return useQuery({
    queryKey: queryKeys.gifts,
    queryFn: () => api.get<GiftsDTO>('/api/gifts'),
    refetchInterval: 60_000,
  });
}

export function useSendGift() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (body: SendGiftRequest) => api.post<GiftResponse>('/api/gifts', body),
    onSuccess: ({ coins }) => {
      setCoins(coins);
      void qc.invalidateQueries({ queryKey: queryKeys.gifts });
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}

export function useOpenGift() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (id: string) => api.post<GiftResponse>(`/api/gifts/${encodeURIComponent(id)}/open`),
    onSuccess: ({ coins }) => {
      setCoins(coins);
      void qc.invalidateQueries({ queryKey: queryKeys.gifts });
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}

/**
 * Trades. `live` polls every few seconds (the trading table is open); otherwise once a minute
 * for the nav badge. When a trade finishes on the other player's click, coins and the bag are
 * refreshed too.
 */
export function useTrades(live = false) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.trades,
    queryFn: () => api.get<TradesDTO>('/api/trades'),
    refetchInterval: live ? 4_000 : 60_000,
  });
  // '' = loaded, no finished trades yet; null = not loaded yet.
  const lastDone = query.data ? (query.data.recent.find((t) => t.status === 'done')?.id ?? '') : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (lastDone === null) return;
    if (seen.current !== null && seen.current !== lastDone) {
      void qc.invalidateQueries({ queryKey: queryKeys.me });
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    }
    seen.current = lastDone;
  }, [lastDone, qc]);
  return query;
}

export function useStartTrade() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (withId: string) => api.post<TradeDTO>('/api/trades', { with: withId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.trades }),
  });
}

export function useSetTradeOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, offer }: { id: string; offer: TradeOfferRequest }) =>
      api.put<TradeDTO>(`/api/trades/${encodeURIComponent(id)}/offer`, offer),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.trades }),
  });
}

export function useConfirmTrade() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<TradeResponse>(`/api/trades/${encodeURIComponent(id)}/confirm`, { version }),
    onSuccess: ({ coins, trade }) => {
      setCoins(coins);
      if (trade.status === 'done') void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.trades }),
  });
}

export function useCancelTrade() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<TradeDTO>(`/api/trades/${encodeURIComponent(id)}/cancel`),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.trades }),
  });
}

export function useSaveRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, body }: { roomId: string; body: SaveRoomRequest }) =>
      (await api.put<{ room: RoomDTO }>(`/api/house/rooms/${encodeURIComponent(roomId)}`, body)).room,
    onSuccess: (room) => {
      qc.setQueryData<HouseDTO>(queryKeys.house, (h) =>
        h ? { ...h, rooms: h.rooms.map((r) => (r.id === room.id ? room : r)) } : h,
      );
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}

export function usePlantCrop(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { x: number; y: number; seedId: string }) => api.post(`/api/house/rooms/${encodeURIComponent(roomId)}/plant`, body),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: queryKeys.house }); void qc.invalidateQueries({ queryKey: queryKeys.inventory }); },
  });
}

export function useHarvestCrop(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { x: number; y: number }) => api.post(`/api/house/rooms/${encodeURIComponent(roomId)}/harvest`, body),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: queryKeys.house }); void qc.invalidateQueries({ queryKey: queryKeys.inventory }); },
  });
}

export function useCollectEgg(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { x: number; y: number }) => api.post<{ eggId: string }>(`/api/house/rooms/${encodeURIComponent(roomId)}/eggs`, body),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: queryKeys.house }); void qc.invalidateQueries({ queryKey: queryKeys.inventory }); },
  });
}

// ---- daily login bonus + birthday ----

/** Collects whatever bonus is due today. The server decides; calling it again the same day pays nothing. */
export function useClaimBonus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<BonusClaimResponse>('/api/bonus/claim'),
    onSuccess: (res) => qc.setQueryData(queryKeys.me, res.user),
  });
}

/** Saves the player's birthday (only once). */
export function useSetBirthday() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Birthday) => api.post<{ user: UserDTO }>('/api/birthday', body),
    onSuccess: ({ user }) => qc.setQueryData(queryKeys.me, user),
  });
}

// ---- daily wheel ----

/** The town's season. Checked every couple of minutes, so a change made with `npm run season` shows up without a reload. */
export function useSeason() {
  return useQuery({
    queryKey: queryKeys.season,
    queryFn: () => api.get<SeasonDTO>('/api/season'),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
}

export function useWheel() {
  return useQuery({ queryKey: queryKeys.wheel, queryFn: () => api.get<WheelDTO>('/api/wheel') });
}

/**
 * Spins the wheel. The new balance and cooldown are held back until `reveal` is called,
 * so the coin badge doesn't give the prize away before the wheel stops.
 */
export function useSpinWheel() {
  const qc = useQueryClient();
  const spin = useMutation({
    mutationFn: () => api.post<SpinResponse>('/api/wheel/spin'),
    onError: () => qc.invalidateQueries({ queryKey: queryKeys.wheel }),
  });
  const reveal = useCallback(
    (res: SpinResponse) => {
      qc.setQueryData<WheelDTO>(queryKeys.wheel, res);
      qc.setQueryData<UserDTO | null>(queryKeys.me, (me) => (me ? { ...me, coins: res.coins } : me));
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
    [qc],
  );
  return { spin, reveal };
}

// ---- minigames ----

export function useGamesProgress() {
  return useQuery({
    queryKey: queryKeys.games,
    queryFn: () => api.get<GamesDTO>('/api/games'),
  });
}

/** Today's daily challenges. Refreshed whenever a round or job shift might have moved one along. */
export function useChallenges() {
  return useQuery({
    queryKey: queryKeys.challenges,
    queryFn: () => api.get<ChallengesDTO>('/api/challenges'),
    refetchInterval: 60_000,
  });
}

export const gamesApi = {
  start: (gameId: string) => api.post<StartGameResponse>(`/api/games/${encodeURIComponent(gameId)}/start`),
  answer: (gameId: string, body: TriviaAnswerRequest) =>
    api.post<TriviaAnswerResponse>(`/api/games/${encodeURIComponent(gameId)}/answer`, body),
};

export function useFinishGame(gameId: string) {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (body: FinishGameRequest) =>
      api.post<FinishGameResponse>(`/api/games/${encodeURIComponent(gameId)}/finish`, body),
    onSuccess: (res) => {
      setCoins(res.coins);
      void qc.invalidateQueries({ queryKey: queryKeys.games });
      void qc.invalidateQueries({ queryKey: queryKeys.challenges });
    },
  });
}

export function useBuy() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (body: { itemId: string; quantity: number }) => api.post<BuyResponse>('/api/shop/buy', body),
    onSuccess: (res) => {
      setCoins(res.coins);
      qc.setQueryData<InventoryEntryDTO[]>(queryKeys.inventory, (inv) => {
        if (!inv) return inv;
        const existing = inv.find((e) => e.itemId === res.itemId);
        const rest = inv.filter((e) => e.itemId !== res.itemId);
        return [...rest, { itemId: res.itemId, quantity: res.quantity, inUse: existing?.inUse ?? 0 }];
      });
    },
  });
}

/** Buys a whole theme set. The server decides which pieces are missing and what they cost. */
export function useBuyPack() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: (packId: string) => api.post<BuyPackResponse>(`/api/shop/packs/${encodeURIComponent(packId)}/buy`),
    onSuccess: (res) => {
      setCoins(res.coins);
      void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}

// ---- farm field (Sunny Acres) ----

/** Your own farm, or (with an owner id) someone else's to look around. */
export function useFarmField(ownerId?: string) {
  return useQuery({
    queryKey: [...queryKeys.farm, ownerId ?? 'mine'],
    queryFn: () => api.get<FarmFieldDTO>(ownerId ? `/api/farm/visit/${encodeURIComponent(ownerId)}` : '/api/farm'),
  });
}

/** Other players' farms you can visit. */
export function useFarmList(enabled = true) {
  return useQuery({ queryKey: [...queryKeys.farm, 'list'], queryFn: () => api.get<FarmListingDTO[]>('/api/farm/farms'), enabled });
}

export type FarmAction =
  | { kind: 'buy' | 'buyRow' | 'buyLand' }
  | { kind: 'till' | 'water' | 'harvest'; slot: number }
  | { kind: 'plant'; slot: number; seedId: string }
  | { kind: 'build'; building: string; x: number; y: number }
  | { kind: 'move'; id: string; x: number; y: number }
  | { kind: 'animal'; buildingId: string; itemId: string }
  | { kind: 'egg'; animalId: string };

type FarmResult = { field: FarmFieldDTO; produceId?: string; quantity?: number; eggId?: string };

/** Every farm action answers with your whole farm; most also change coins or the bag. */
export function useFarmAction() {
  const qc = useQueryClient();
  const setCoins = useSetCoins();
  return useMutation({
    mutationFn: async (a: FarmAction): Promise<FarmResult> => {
      const post = (url: string, body?: unknown) => api.post<FarmFieldDTO>(url, body).then((field) => ({ field }));
      switch (a.kind) {
        case 'buy':
          return post('/api/farm/buy');
        case 'buyRow':
          return post('/api/farm/rows/buy');
        case 'buyLand':
          return post('/api/farm/land/buy');
        case 'plant':
          return post(`/api/farm/rows/${a.slot}/plant`, { seedId: a.seedId });
        case 'harvest':
          return api.post<FarmResult>(`/api/farm/rows/${a.slot}/harvest`);
        case 'till':
        case 'water':
          return post(`/api/farm/rows/${a.slot}/${a.kind}`);
        case 'build':
          return post('/api/farm/build', { kind: a.building, x: a.x, y: a.y });
        case 'move':
          return post(`/api/farm/buildings/${a.id}/move`, { x: a.x, y: a.y });
        case 'animal':
          return post(`/api/farm/buildings/${a.buildingId}/animals`, { itemId: a.itemId });
        case 'egg':
          return api.post<FarmResult>(`/api/farm/animals/${a.animalId}/egg`);
      }
    },
    onSuccess: ({ field }, a) => {
      qc.setQueryData([...queryKeys.farm, 'mine'], field);
      setCoins(field.coins);
      if (a.kind === 'plant' || a.kind === 'harvest' || a.kind === 'egg') void qc.invalidateQueries({ queryKey: queryKeys.inventory });
    },
  });
}
