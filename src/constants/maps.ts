import deAncientImg from '../assets/maps/de_ancient.webp';
import deAnubisImg from '../assets/maps/de_anubis.webp';
import deCacheImg from '../assets/maps/de_cache.webp';
import deCobblestoneImg from '../assets/maps/de_cobblestone.webp';
import deDust2Img from '../assets/maps/de_dust2.webp';
import deInfernoImg from '../assets/maps/de_inferno.webp';
import deMirageImg from '../assets/maps/de_mirage.webp';
import deNukeImg from '../assets/maps/de_nuke.webp';
import deOverpassImg from '../assets/maps/de_overpass.webp';
import deTrainImg from '../assets/maps/de_train.webp';
import deVertigoImg from '../assets/maps/de_vertigo.webp';
import { MAP_DESCRIPTORS, type MapDescriptor } from './game';

export interface MapAssetMeta extends MapDescriptor {
  image: string;
  accentClass: string;
}

const MAP_IMAGE_BY_ID: Record<string, string> = {
  de_mirage: deMirageImg,
  de_dust2: deDust2Img,
  de_inferno: deInfernoImg,
  de_nuke: deNukeImg,
  de_ancient: deAncientImg,
  de_anubis: deAnubisImg,
  de_cache: deCacheImg,
  de_overpass: deOverpassImg,
  de_train: deTrainImg,
  de_vertigo: deVertigoImg,
  de_cobblestone: deCobblestoneImg
};

export const ALL_CS2_MAPS: MapAssetMeta[] = MAP_DESCRIPTORS.map((descriptor) => ({
  ...descriptor,
  image: MAP_IMAGE_BY_ID[descriptor.id] || deMirageImg,
  accentClass: `map-accent-${descriptor.id}`
}));

export function getMapMeta(id: string): MapAssetMeta | null {
  return ALL_CS2_MAPS.find((m) => m.id === id) || null;
}
