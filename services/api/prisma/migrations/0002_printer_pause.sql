-- Printing held by the shop, from its phone or its PC, until this moment.
-- Null, or a moment that has passed, means it prints as usual.
ALTER TABLE "Printer" ADD COLUMN "pausedUntil" DATETIME;
