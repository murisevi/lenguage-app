import type { OutingSituation } from '@lenguage/core';

export const DANISH_SITUATIONS: OutingSituation[] = [
  {
    id: 'bakery',
    titleEs: 'Panadería',
    phrases: [
      { text: 'Hej! Jeg vil gerne have et rugbrød og to rundstykker.', translationEs: '¡Hola! Querría un pan de centeno y dos panecillos.' },
      { text: 'Har I flere kanelsnegle?', translationEs: '¿Os quedan caracolas de canela?' },
      { text: 'Så tager jeg en bolle i stedet for.', translationEs: 'Entonces me llevo un bollo en su lugar.' },
      { text: 'Kan jeg betale med kort?', translationEs: '¿Puedo pagar con tarjeta?' },
      { text: 'Ellers tak, hav en god dag!', translationEs: 'Nada más, gracias, ¡que tengas un buen día!' },
    ],
  },
  {
    id: 'cafe',
    titleEs: 'Cafetería',
    phrases: [
      { text: 'Jeg vil gerne bede om en kaffe med havremælk.', translationEs: 'Querría pedir un café con leche de avena.' },
      { text: 'Er det her eller til at tage med?', translationEs: '¿Es para aquí o para llevar?' },
      { text: 'Det er til at tage med, tak.', translationEs: 'Es para llevar, gracias.' },
      { text: 'Undskyld, kan du gentage det lidt langsommere?', translationEs: 'Disculpa, ¿puedes repetir eso un poco más despacio?' },
    ],
  },
  {
    id: 'supermarket',
    titleEs: 'Supermercado',
    phrases: [
      { text: 'Undskyld, hvor finder jeg mælk og smør?', translationEs: 'Disculpa, ¿dónde encuentro leche y mantequilla?' },
      { text: 'Jeg skal ikke have en pose, tak.', translationEs: 'No necesito bolsa, gracias.' },
      { text: 'Må jeg få bonen, tak?', translationEs: '¿Me das el recibo, por favor?' },
      { text: 'Hvad koster den her?', translationEs: '¿Cuánto cuesta esto?' },
    ],
  },
  {
    id: 'transport',
    titleEs: 'Metro y tren',
    phrases: [
      { text: 'Kører dette tog til Nørreport?', translationEs: '¿Este tren va a Nørreport?' },
      { text: 'Hvilken perron går toget fra?', translationEs: '¿De qué andén sale el tren?' },
      { text: 'Undskyld, skal du af her?', translationEs: 'Disculpa, ¿te bajas aquí?' },
      { text: 'Hvornår kommer næste metro?', translationEs: '¿Cuándo llega el próximo metro?' },
    ],
  },
  {
    id: 'doctor',
    titleEs: 'Médico y farmacia',
    phrases: [
      { text: 'Jeg har en tid klokken ti.', translationEs: 'Tengo cita a las diez.' },
      { text: 'Jeg har ondt i halsen og lidt feber.', translationEs: 'Me duele la garganta y tengo un poco de fiebre.' },
      { text: 'Hvor ofte skal jeg tage medicinen?', translationEs: '¿Con qué frecuencia debo tomar la medicina?' },
      { text: 'Jeg forstår lidt dansk, men tal gerne langsomt.', translationEs: 'Entiendo un poco de danés, pero habla despacio por favor.' },
    ],
  },
];
