// Ícones vetoriais (Phosphor, licença MIT). O nome guardado nos dados é o nome do ícone.
import {
  ArrowDownLeft, ArrowsLeftRight, ArrowUpRight, Bank, BeerStein, Bell, BookOpen, Briefcase, Bus, CalendarBlank, Car,
  CaretDown, CaretLeft, CaretRight, ChartBar, ChartLineUp, Check, CheckCircle, CloudArrowUp, CloudCheck, CloudSlash, Coffee,
  Coins, Copy, CreditCard, CurrencyBtc, DotsThreeCircle, DownloadSimple, Drop, FilmSlate, FirstAidKit, ForkKnife,
  GasPump, Gear, Gift, GraduationCap, Hamburger, Heart, Hourglass, House, Info, Lightbulb, Lightning, ListBullets, Moon, Moped,
  MusicNotes, Newspaper, PawPrint, PencilSimple, PiggyBank, Pizza, Plus, PlusCircle, Popcorn, Receipt, Repeat, RocketLaunch,
  Scroll, ShoppingBag, ShoppingCart, SignOut, Sparkle, SquaresFour, Sun, Target, Taxi, Television, Trash, TrendDown, TrendUp,
  Tray, TShirt, UploadSimple, VinylRecord, Wallet, Warning, WifiHigh, X, Barbell, GameController, Airplane, Wrench, Baby,
  Bicycle, Smiley, Student, Pill, Cigarette, Scissors, MagnifyingGlass, Export, ArrowRight, HandHeart, Key, ArrowsClockwise, Tag, ArrowsDownUp, type Icon as PhIcon, type IconWeight,
} from "@phosphor-icons/react";

const MAP: Record<string, PhIcon> = {
  ArrowDownLeft, ArrowsLeftRight, ArrowUpRight, Bank, BeerStein, Bell, BookOpen, Briefcase, Bus, CalendarBlank, Car,
  CaretDown, CaretLeft, CaretRight, ChartBar, ChartLineUp, Check, CheckCircle, CloudArrowUp, CloudCheck, CloudSlash, Coffee,
  Coins, Copy, CreditCard, CurrencyBtc, DotsThreeCircle, DownloadSimple, Drop, FilmSlate, FirstAidKit, ForkKnife,
  GasPump, Gear, Gift, GraduationCap, Hamburger, Heart, Hourglass, House, Info, Lightbulb, Lightning, ListBullets, Moon, Moped,
  MusicNotes, Newspaper, PawPrint, PencilSimple, PiggyBank, Pizza, Plus, PlusCircle, Popcorn, Receipt, Repeat, RocketLaunch,
  Scroll, ShoppingBag, ShoppingCart, SignOut, Sparkle, SquaresFour, Sun, Target, Taxi, Television, Trash, TrendDown, TrendUp,
  Tray, TShirt, UploadSimple, VinylRecord, Wallet, Warning, WifiHigh, X, Barbell, GameController, Airplane, Wrench, Baby,
  Bicycle, Smiley, Student, Pill, Cigarette, Scissors, MagnifyingGlass, Export, ArrowRight, HandHeart, Key, ArrowsClockwise, Tag, ArrowsDownUp,
};

/** Ícones oferecidos ao criar categoria, conta ou atalho. */
export const ICON_CHOICES = [
  "ForkKnife", "Hamburger", "Pizza", "Coffee", "Moped", "ShoppingCart", "ShoppingBag", "Bus", "Car", "Taxi", "Bicycle", "GasPump",
  "Airplane", "BeerStein", "Popcorn", "FilmSlate", "GameController", "MusicNotes", "Television", "TShirt", "Scissors", "House",
  "Lightning", "Drop", "WifiHigh", "FirstAidKit", "Pill", "Barbell", "GraduationCap", "BookOpen", "Student", "Gift", "Heart",
  "PawPrint", "Baby", "Wrench", "Receipt", "Cigarette", "Briefcase", "Coins", "ArrowDownLeft", "PlusCircle", "Bank", "Wallet",
  "CreditCard", "PiggyBank", "Hourglass", "RocketLaunch", "VinylRecord", "Target", "Scroll", "ChartLineUp", "CurrencyBtc",
  "Sparkle", "CheckCircle", "Smiley", "DotsThreeCircle",
];

export const COLOR_CHOICES = ["amarelo", "azul", "salmao", "lilas", "menta", "laranja", "rosa", "areia", "cinza", "roxo", "verde"];

export function Icon({ name, size = 20, weight = "bold", className }: { name: string; size?: number; weight?: IconWeight; className?: string }) {
  const C = MAP[name] ?? DotsThreeCircle;
  return <C size={size} weight={weight} className={className} aria-hidden />;
}
