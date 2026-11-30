export const ALTA_YAKINLIK = 120;

export function alttaMi({ scrollHeight, scrollTop, clientHeight }, yakinlik = ALTA_YAKINLIK) {
  return scrollHeight - scrollTop - clientHeight <= yakinlik;
}

export function kaydirmaYenile({ sabitAltta, oncekiTop, scrollHeight, clientHeight }) {
  return sabitAltta ? Math.max(0, scrollHeight - clientHeight) : oncekiTop;
}
