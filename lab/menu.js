// Synthetic menu. Only these ids, counts and mock destinations can be submitted.
export const labMenu = [
  ['burger','brasa','Hamburguesa clásica',18000,'donatello/burguer-clasica'],
  ['wings','brasa','Alitas BBQ',22000,'donatello/alitas'],
  ['cherry','brasa','Limonada cerezada',8000,'donatello/limonada-cerezada'],
  ['fries','brasa','Salchipapa especial',16000,'donatello/salchipapa-especial'],
  ['chicken','miga','Sándwich de pollo',14000,'croasan-bloom/sandwich-pollo-hd'],
  ['ham','miga','Jamón y queso',12000,'croasan-bloom/jamon-queso-hd'],
  ['oreo','miga','Granizado de Oreo',9000,'croasan-bloom/gran-oreo-hd'],
  ['coffee','miga','Dalgona frío',9000,'croasan-bloom/dalgona-frio']
].map(([id,shop,name,price,photo])=>({id,shop,name,price,photo}));
