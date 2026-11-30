// Ana süreç disk kodu sürüm kontrolü için saf mantık.
function surumDegisti(baslangic, simdiki) {
  return baslangic !== null && baslangic !== undefined && simdiki !== null && simdiki !== undefined
    && Number.isFinite(Number(baslangic)) && Number.isFinite(Number(simdiki)) && Number(simdiki) > Number(baslangic);
}

module.exports = { surumDegisti };

