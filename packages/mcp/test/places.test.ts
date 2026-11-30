import assert from "node:assert/strict";
import { test } from "node:test";
import { placeOf } from "../src/places.js";

test("places count blocks and steps from one, as precheck does", () => {
  assert.equal(placeOf(["blocks", 0, "alert", "zone"]), "block 1 alert.zone");
  assert.equal(placeOf(["blocks", 2, "steps", 1, "alert", "watts"]), "block 3 step 2 alert.watts");
  assert.equal(placeOf(["blocks", 0, "rest"]), "block 1 rest");
  assert.equal(placeOf(["warmup", "time"]), "warmup time");
  assert.equal(placeOf(["activity"]), "activity");
  assert.equal(placeOf([]), "");
});
