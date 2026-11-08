-- CreateTable
CREATE TABLE "PetActivity" (
    "petId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "lastAt" DATETIME NOT NULL,

    PRIMARY KEY ("petId", "key"),
    CONSTRAINT "PetActivity_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- "Dog" became a family of breeds; existing dogs become Beagles (same art as before).
UPDATE "Pet" SET "speciesId" = 'dog_beagle' WHERE "speciesId" = 'dog';
