import {describe,expect,it} from "vitest";
import {calculateAlcoholEconomics} from "@/domain/bar-alcohol";

const source={status:"CURRENT" as const,asOf:"2026-09-02T08:00:00Z",message:"test"};

describe("beer and alcohol profitability",()=>{
 it("costs a direct bottled beer match and calculates gross profit",()=>{const result=calculateAlcoholEconomics({items:[{name:"Modelo Especial",category:"Cerveza",quantity:10,revenue:700}],supplies:[{name:"Modelo Especial",price:20,priceWithTaxes:24,presentationUnit:"piece",recipeUnit:"piece",presentationToRecipeMultiplier:1}],costSource:source});expect(result.beer.sales).toBe(700);expect(result.beer.estimatedCost).toBe(240);expect(result.beer.estimatedGrossProfit).toBe(460);expect(result.beer.costCoveragePct).toBe(100)});
 it("does not invent a cost for a cocktail supplied in milliliters",()=>{const result=calculateAlcoholEconomics({items:[{name:"Margarita",category:"Cocktails",quantity:4,revenue:600}],supplies:[{name:"Margarita",price:400,priceWithTaxes:464,presentationUnit:"bottle",recipeUnit:"ml",presentationToRecipeMultiplier:750}],costSource:source});expect(result.alcohol.sales).toBe(600);expect(result.alcohol.estimatedCost).toBeNull();expect(result.alcohol.costCoveragePct).toBe(0);expect(result.unmatchedItems[0]?.name).toBe("Margarita")});
});
