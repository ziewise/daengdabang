import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isRuffwearOrderItem, ruffwearDeliveryNote} from '../lib/shipping-policy.ts';

test('Ruffwear arrival applies only to approved supplier items',()=>{
  const p={brandEn:'Ruffwear',supplierCatalogSource:'jsk_approved_account',supplierGoodsNo:'123'};
  assert.equal(isRuffwearOrderItem(p),true);
  for(const changes of [{supplierCatalogHistorical:true},{supplierGoodsNo:''},{brandEn:'Rex Specs'},{supplierCatalogSource:''}])
    assert.equal(isRuffwearOrderItem({...p,...changes}),false);
});
test('delivery guidance names completion, business days and exceptions',()=>{
  for(const term of ['2영업일','3영업일','오후 2시','결제 완료','토·일·공휴일','다음 영업일']) assert.ok(ruffwearDeliveryNote('ko').includes(term));
  assert.match(ruffwearDeliveryNote('en'), /2 PM KST/);
});