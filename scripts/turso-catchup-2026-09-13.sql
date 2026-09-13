-- One-off catch-up for the production Turso database, 2026-09-13: the
-- Status.persistence column (already in the 0_init baseline for fresh
-- databases) and the seed values for the conditions that linger. Run once:
--   turso db shell <db name> < scripts/turso-catchup-2026-09-13.sql
-- Every later schema change ships as a file under prisma/migrations instead.
ALTER TABLE Status ADD COLUMN persistence TEXT NOT NULL DEFAULT 'timed';
UPDATE Status SET clearChance = 0 WHERE persistence = 'timed';
UPDATE Status SET persistence = 'lingering', clearChance = 30 WHERE name = 'asleep';
UPDATE Status SET persistence = 'lingering', clearChance = 5 WHERE name = 'burning';
UPDATE Status SET persistence = 'lingering', clearChance = 0 WHERE name = 'poisoned';
UPDATE Status SET persistence = 'lingering', clearChance = 20 WHERE name = 'frozen';
UPDATE Status SET persistence = 'lingering', clearChance = 30 WHERE name = 'confused';
UPDATE Status SET persistence = 'lingering', clearChance = 0 WHERE name = 'seeded';
UPDATE Status SET persistence = 'lingering', clearChance = 10 WHERE name = 'paralysed';
UPDATE Status SET persistence = 'lingering', clearChance = 5 WHERE name = 'regenerating';
UPDATE Status SET persistence = 'lingering', clearChance = 5 WHERE name = 'blessed';
UPDATE Status SET persistence = 'lingering', clearChance = 5 WHERE name = 'bleeding';
