import assert from "node:assert/strict";
import test from "node:test";

test("cart total includes quantity", () => {
  const cart = [{ price: 125, quantity: 2 }, { price: 50, quantity: 1 }];
  assert.equal(cart.reduce((sum, item) => sum + item.price * item.quantity, 0), 300);
});
