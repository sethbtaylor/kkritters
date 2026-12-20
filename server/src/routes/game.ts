import { Router } from 'express';
import {
  adoptSchema,
  birthdaySchema,
  farmAnimalSchema,
  farmBuildSchema,
  farmMoveSchema,
  farmPlantSchema,
  buySchema,
  confirmTradeSchema,
  chooseVehicleSchema,
  finishGameSchema,
  petActionSchema,
  petActivitySchema,
  plantCropSchema,
  gardenSpotSchema,
  moveHomeSchema,
  saveRoomSchema,
  sendGiftSchema,
  sendMailSchema,
  startTradeSchema,
  startJobSchema,
  takeOffSchema,
  tradeOfferSchema,
  triviaAnswerSchema,
  wearSchema,
  type CatalogDTO,
  type TreatResponse,
} from '@kk/shared';
import { currentUser, requireAuth } from '../auth/middleware.ts';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { parseBody } from '../lib/validate.ts';
import { acceptFriend, addFriend, listFriends, removeFriend } from '../services/friends.ts';
import { listGifts, openGift, sendGift } from '../services/gifts.ts';
import { cancelTrade, confirmTrade, getTrade, listTrades, setTradeOffer, startTrade } from '../services/trades.ts';
import { getHouse, saveRoom } from '../services/house.ts';
import { collectEgg } from '../services/farm.ts';
import { harvestCrop, plantCrop } from '../services/garden.ts';
import { buyHome, moveHome } from '../services/homes.ts';
import { collectPay, getJobs, quitJob, startJob } from '../services/jobs.ts';
import { listInventory } from '../services/inventory.ts';
import { getChallenges } from '../services/challenges.ts';
import { getMail, markMailRead, sendMail } from '../services/mail.ts';
import { answerTrivia, finishGame, listGameProgress, startGame } from '../services/minigames.ts';
import { getSeason } from '../services/season.ts';
import { listNeighborhood, listParkPlayers, visitHome } from '../services/park.ts';
import { adoptPet, careForPet, cuddlePet, getPet, listPets, treatPet, useFurniture, type CareAction } from '../services/pets.ts';
import { buyItem, buyThemePack } from '../services/shop.ts';
import { buyVehicle, chooseVehicle, getGarage } from '../services/vehicles.ts';
import { takeOff, wearItem } from '../services/wardrobe.ts';
import { getWheel, spinWheel } from '../services/wheel.ts';
import { claimBonuses, setBirthday } from '../services/bonus.ts';
import {
  addFarmAnimal,
  buildOnFarm,
  buyFarmLand,
  buyFarmPlot,
  buyFarmRow,
  collectFarmEgg,
  getFarmField,
  harvestRow,
  listFarms,
  moveFarmBuilding,
  plantRow,
  tillRow,
  waterRow,
} from '../services/farmField.ts';

export function gameRoutes() {
  const router = Router();

  // Public: game name, species, items, prices, rooms, minigame rules, vehicles.
  // Trivia answers and the word filter are NOT here.
  router.get('/catalog', (_req, res) => {
    const { config, species, colors, items, rooms, minigames, vehicles, health, themes, homes, jobs } = getGameData();
    const body: CatalogDTO = { game: config, species, colors, items, rooms, minigames, vehicles, health, themes, homes, jobs };
    res.json(body);
  });

  router.use(requireAuth);

  // ---- pets ----
  router.get('/pets', async (req, res) => {
    res.json({ pets: await listPets(currentUser(req).id) });
  });

  router.post('/pets', async (req, res) => {
    const input = parseBody(adoptSchema, req.body);
    res.status(201).json({ pet: await adoptPet(currentUser(req).id, input) });
  });

  router.get('/pets/:petId', async (req, res) => {
    res.json({ pet: await getPet(currentUser(req).id, req.params.petId) });
  });

  for (const action of ['feed', 'play', 'rest'] satisfies CareAction[]) {
    router.post(`/pets/:petId/${action}`, async (req, res) => {
      const { itemId } = parseBody(petActionSchema, req.body);
      res.json({ pet: await careForPet(currentUser(req).id, req.params.petId, action, itemId) });
    });
  }

  router.post('/pets/:petId/activity', async (req, res) => {
    const { itemId } = parseBody(petActivitySchema, req.body);
    res.json({ pet: await useFurniture(currentUser(req).id, req.params.petId, itemId) });
  });

  router.post('/pets/:petId/cuddle', async (req, res) => {
    res.json({ pet: await cuddlePet(currentUser(req).id, req.params.petId) });
  });

  // The doctor's office in town. The server decides the price (or that it's free).
  router.post('/pets/:petId/treat', async (req, res) => {
    const body: TreatResponse = await treatPet(currentUser(req).id, req.params.petId);
    res.json(body);
  });

  router.post('/pets/:petId/wear', async (req, res) => {
    const { itemId } = parseBody(wearSchema, req.body);
    res.json({ pet: await wearItem(currentUser(req).id, req.params.petId, itemId) });
  });

  router.post('/pets/:petId/take-off', async (req, res) => {
    const { slot } = parseBody(takeOffSchema, req.body);
    res.json({ pet: await takeOff(currentUser(req).id, req.params.petId, slot) });
  });

  // ---- Job Office ----
  router.get('/jobs', async (req, res) => {
    res.json(await getJobs(currentUser(req).id));
  });

  router.post('/pets/:petId/job', async (req, res) => {
    const { jobId } = parseBody(startJobSchema, req.body);
    res.json(await startJob(currentUser(req).id, req.params.petId, jobId));
  });

  router.post('/pets/:petId/job/collect', async (req, res) => {
    res.json(await collectPay(currentUser(req).id, req.params.petId));
  });

  router.post('/pets/:petId/job/quit', async (req, res) => {
    res.json(await quitJob(currentUser(req).id, req.params.petId));
  });

  // ---- inventory & shop ----
  router.get('/inventory', async (req, res) => {
    res.json({ items: await listInventory(prisma, currentUser(req).id) });
  });

  router.post('/shop/buy', async (req, res) => {
    const { itemId, quantity } = parseBody(buySchema, req.body);
    res.json(await buyItem(currentUser(req).id, itemId, quantity));
  });

  // A whole theme set. The server works out which pieces are missing and what they cost.
  router.post('/shop/packs/:packId/buy', async (req, res) => {
    res.json(await buyThemePack(currentUser(req).id, req.params.packId));
  });

  // ---- house ----
  router.get('/house', async (req, res) => {
    res.json(await getHouse(currentUser(req).id));
  });

  router.put('/house/rooms/:roomId', async (req, res) => {
    const input = parseBody(saveRoomSchema, req.body);
    res.json({ room: await saveRoom(currentUser(req).id, req.params.roomId, input) });
  });

  router.post('/house/rooms/:roomId/plant', async (req, res) => {
    const { x, y, seedId } = parseBody(plantCropSchema, req.body);
    res.status(201).json({ crop: await plantCrop(currentUser(req).id, req.params.roomId, x, y, seedId) });
  });

  // ---- farm field (Sunny Acres) ----
  const slotOf = (raw: string) => (/^\d{1,2}$/.test(raw) ? Number(raw) : -1);
  router.get('/farm', async (req, res) => {
    res.json(await getFarmField(prisma, currentUser(req).id));
  });
  router.post('/farm/buy', async (req, res) => {
    res.json(await buyFarmPlot(currentUser(req).id));
  });
  router.post('/farm/rows/buy', async (req, res) => {
    res.json(await buyFarmRow(currentUser(req).id));
  });
  router.post('/farm/rows/:slot/till', async (req, res) => {
    res.json(await tillRow(currentUser(req).id, slotOf(req.params.slot)));
  });
  router.post('/farm/rows/:slot/plant', async (req, res) => {
    const { seedId } = parseBody(farmPlantSchema, req.body);
    res.json(await plantRow(currentUser(req).id, slotOf(req.params.slot), seedId));
  });
  router.post('/farm/rows/:slot/water', async (req, res) => {
    res.json(await waterRow(currentUser(req).id, slotOf(req.params.slot)));
  });
  router.post('/farm/rows/:slot/harvest', async (req, res) => {
    res.json(await harvestRow(currentUser(req).id, slotOf(req.params.slot)));
  });
  router.get('/farm/farms', async (req, res) => {
    res.json(await listFarms(currentUser(req).id));
  });
  router.get('/farm/visit/:userId', async (req, res) => {
    res.json(await getFarmField(prisma, req.params.userId, currentUser(req).id));
  });
  router.post('/farm/land/buy', async (req, res) => {
    res.json(await buyFarmLand(currentUser(req).id));
  });
  router.post('/farm/build', async (req, res) => {
    const { kind, x, y } = parseBody(farmBuildSchema, req.body);
    res.json(await buildOnFarm(currentUser(req).id, kind, x, y));
  });
  router.post('/farm/buildings/:id/move', async (req, res) => {
    const { x, y } = parseBody(farmMoveSchema, req.body);
    res.json(await moveFarmBuilding(currentUser(req).id, req.params.id, x, y));
  });
  router.post('/farm/buildings/:id/animals', async (req, res) => {
    const { itemId } = parseBody(farmAnimalSchema, req.body);
    res.json(await addFarmAnimal(currentUser(req).id, req.params.id, itemId));
  });
  router.post('/farm/animals/:id/egg', async (req, res) => {
    res.json(await collectFarmEgg(currentUser(req).id, req.params.id));
  });

  router.post('/house/rooms/:roomId/eggs', async (req, res) => {
    const { x, y } = parseBody(gardenSpotSchema, req.body);
    res.json(await collectEgg(currentUser(req).id, req.params.roomId, x, y));
  });

  router.post('/house/rooms/:roomId/harvest', async (req, res) => {
    const { x, y } = parseBody(gardenSpotSchema, req.body);
    res.json(await harvestCrop(currentUser(req).id, req.params.roomId, x, y));
  });

  // ---- real estate ----
  router.post('/homes/:homeId/buy', async (req, res) => {
    res.json(await buyHome(currentUser(req).id, req.params.homeId));
  });

  router.put('/house/home', async (req, res) => {
    const { homeId } = parseBody(moveHomeSchema, req.body);
    res.json(await moveHome(currentUser(req).id, homeId));
  });

  // ---- park (read-only visits) ----
  router.get('/park', async (req, res) => {
    res.json({ players: await listParkPlayers(currentUser(req).id) });
  });

  router.get('/neighborhood', async (_req, res) => {
    res.json({ homes: await listNeighborhood() });
  });

  router.get('/park/:userId', async (req, res) => {
    res.json(await visitHome(currentUser(req).id, req.params.userId));
  });

  // ---- friends ----
  router.get('/friends', async (req, res) => {
    res.json(await listFriends(currentUser(req).id));
  });

  router.post('/friends/:userId', async (req, res) => {
    res.json(await addFriend(currentUser(req).id, req.params.userId));
  });

  router.post('/friends/:userId/accept', async (req, res) => {
    res.json(await acceptFriend(currentUser(req).id, req.params.userId));
  });

  /** Decline a request, take one back, or unfriend. */
  router.delete('/friends/:userId', async (req, res) => {
    res.json(await removeFriend(currentUser(req).id, req.params.userId));
  });

  // ---- garage ----
  router.get('/garage', async (req, res) => {
    res.json(await getGarage(currentUser(req).id));
  });

  router.post('/garage/:vehicleId/buy', async (req, res) => {
    res.json(await buyVehicle(currentUser(req).id, req.params.vehicleId));
  });

  router.put('/garage/active', async (req, res) => {
    const { vehicleId } = parseBody(chooseVehicleSchema, req.body);
    res.json(await chooseVehicle(currentUser(req).id, vehicleId));
  });

  // ---- mail ----
  router.get('/mail', async (req, res) => {
    res.json(await getMail(currentUser(req).id));
  });

  router.post('/mail', async (req, res) => {
    const input = parseBody(sendMailSchema, req.body);
    res.status(201).json(await sendMail(currentUser(req).id, input));
  });

  router.put('/mail/:messageId/read', async (req, res) => {
    res.json(await markMailRead(currentUser(req).id, req.params.messageId));
  });

  // ---- gifts ----
  router.get('/gifts', async (req, res) => {
    res.json(await listGifts(currentUser(req).id));
  });

  router.post('/gifts', async (req, res) => {
    const input = parseBody(sendGiftSchema, req.body);
    res.status(201).json(await sendGift(currentUser(req).id, input));
  });

  router.post('/gifts/:giftId/open', async (req, res) => {
    res.json(await openGift(currentUser(req).id, req.params.giftId));
  });

  // ---- trades ----
  router.get('/trades', async (req, res) => {
    res.json(await listTrades(currentUser(req).id));
  });

  router.post('/trades', async (req, res) => {
    const input = parseBody(startTradeSchema, req.body);
    res.status(201).json(await startTrade(currentUser(req).id, input.with));
  });

  router.get('/trades/:tradeId', async (req, res) => {
    res.json(await getTrade(currentUser(req).id, req.params.tradeId));
  });

  router.put('/trades/:tradeId/offer', async (req, res) => {
    const input = parseBody(tradeOfferSchema, req.body);
    res.json(await setTradeOffer(currentUser(req).id, req.params.tradeId, input));
  });

  router.post('/trades/:tradeId/confirm', async (req, res) => {
    const input = parseBody(confirmTradeSchema, req.body);
    res.json(await confirmTrade(currentUser(req).id, req.params.tradeId, input));
  });

  router.post('/trades/:tradeId/cancel', async (req, res) => {
    res.json(await cancelTrade(currentUser(req).id, req.params.tradeId));
  });

  // ---- daily login bonus + birthday ----
  router.post('/bonus/claim', async (req, res) => {
    res.json(await claimBonuses(currentUser(req).id));
  });

  router.post('/birthday', async (req, res) => {
    const birthday = parseBody(birthdaySchema, req.body);
    res.json({ user: await setBirthday(currentUser(req).id, birthday) });
  });

  // ---- daily wheel ----
  router.get('/wheel', async (req, res) => {
    res.json(await getWheel(currentUser(req).id));
  });

  router.post('/wheel/spin', async (req, res) => {
    res.json(await spinWheel(currentUser(req).id));
  });

  // ---- the town's season (calendar, or set with npm run season) ----
  router.get('/season', async (_req, res) => {
    res.json(await getSeason());
  });

  // ---- daily challenges: a few, picked fresh (but the same for everyone) each day ----
  router.get('/challenges', async (req, res) => {
    res.json(await getChallenges(prisma, currentUser(req).id));
  });

  // ---- minigames ----
  router.get('/games', async (req, res) => {
    res.json(await listGameProgress(currentUser(req).id));
  });

  router.post('/games/:gameId/start', async (req, res) => {
    res.json(await startGame(currentUser(req).id, req.params.gameId));
  });

  router.post('/games/:gameId/answer', async (req, res) => {
    const { sessionId, index, choice } = parseBody(triviaAnswerSchema, req.body);
    res.json(await answerTrivia(currentUser(req).id, req.params.gameId, sessionId, index, choice));
  });

  router.post('/games/:gameId/finish', async (req, res) => {
    const { sessionId, score, conceded, served } = parseBody(finishGameSchema, req.body);
    res.json(await finishGame(currentUser(req).id, req.params.gameId, sessionId, score, conceded, served));
  });

  return router;
}
