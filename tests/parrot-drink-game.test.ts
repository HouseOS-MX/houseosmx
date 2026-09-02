import {describe,expect,it} from "vitest";
import {isParrotDrinkItem,normalizeParrotDrinkGame} from "@/server/parrot-drink-game";

describe("Parrot drink game classification",()=>{
  it("includes alcoholic drink categories and known cocktail categories",()=>{
    expect(isParrotDrinkItem({category:"Apapacho Classics and Specials",name:"Margarita"})).toBe(true);
    expect(isParrotDrinkItem({category:"Cervezas",name:"Corona"})).toBe(true);
    expect(isParrotDrinkItem({category:"Mezcal",name:"Mezcal shot"})).toBe(true);
  });

  it("excludes food, merchandise and explicitly non-alcoholic items",()=>{
    expect(isParrotDrinkItem({category:"Food",name:"Burger"})).toBe(false);
    expect(isParrotDrinkItem({category:"Merchandise",name:"T-Shirt"})).toBe(false);
    expect(isParrotDrinkItem({category:"Bebidas",name:"Agua mineral"})).toBe(false);
  });

  it("counts only eligible drink quantity in the game snapshot",()=>{
    const orders=[{uuid:"order-1",status:"FINISHED"}];
    const items=[
      {orderUuid:"order-1",itemStatus:"ACTIVE",itemName:"Margarita",categoryName:"Apapacho Classics and Specials",quantity:2,createdAt:"2026-08-31T23:10:00Z"},
      {orderUuid:"order-1",itemStatus:"ACTIVE",itemName:"Burger",categoryName:"Food",quantity:1,createdAt:"2026-08-31T23:12:00Z"},
    ];
    const result=normalizeParrotDrinkGame({date:"2026-08-31",asOf:"2026-08-31T23:15:00Z",orders,items,rateLimitRemaining:10,truncated:false});
    expect(result.summary.drinks).toBe(2);
    expect(result.summary.excludedItems).toBe(1);
    expect(result.summary.drinkOrders).toBe(1);
    expect(result.coverage.drinkItemsFetched).toBe(1);
  });
});
