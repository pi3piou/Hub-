'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import FrontPage from '@/components/home/FrontPage';
import ResumeStrip from '@/components/home/ResumeStrip';
import WeatherSheet, { Weather } from '@/components/home/WeatherSheet';
import { HOME } from '@/lib/home';
import { getProfileCode } from '@/lib/profile';
import {
  PushState,
  cancelReminder,
  disablePush,
  getPushState,
  enablePush,
  registerServiceWorker,
  scheduleReminder,
} from '@/lib/pushClient';
import {
  OFFSETS,
  ReminderOffset,
  Todo,
  computeFireAt,
  formatDue,
  isOverdue,
  offsetLabel,
  toLocalInputValue,
} from '@/lib/reminders';

/*
 * =============================================================
 * ACCUEIL — le journal du matin, comme dans l'app iOS
 *
 * Dans l'ordre : trois articles non lus, les anime à reprendre,
 * puis les choses à faire. La météo tient sur la ligne de la
 * date ; la toucher ouvre le détail. Le solaire a son onglet.
 * =============================================================
 */

const COORDS_KEY = 'hub_coords';
const TODOS_KEY = 'hub_todos';
const PUSH_SUB_KEY = 'hub_push_subscribed';

function formatToday() {
  const formatted = new Date().toLocaleDateString(
    'fr-FR',
    {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }
  );

  return (
    formatted.charAt(0).toUpperCase() + formatted.slice(1)
  );
}

export default function HubHome() {
  const [today, setToday] = useState('');
  /* Augmente au retour dans l'app : tout se relit. */
  const [visit, setVisit] = useState(0);
  const [greeting, setGreeting] = useState('Bonjour');

  const [weather, setWeather] = useState<Weather | null>(
    null
  );

  const [weatherOpen, setWeatherOpen] = useState(false);

  const [todos, setTodos] = useState<Todo[]>([]);
  const [draft, setDraft] = useState('');
  const [todosReady, setTodosReady] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  /*
   * Réglages de l'échéance : repliés par défaut. La très
   * grande majorité des tâches n'a pas de date, et une
   * ligne de saisie qui affiche d'emblée un calendrier et
   * quatre boutons de rappel transforme « acheter du pain »
   * en formulaire.
   */

  const [dueDraft, setDueDraft] = useState('');

  const [offsetDraft, setOffsetDraft] =
    useState<ReminderOffset>('1h');

  const [showDue, setShowDue] = useState(false);

  const [pushState, setPushState] =
    useState<PushState>('unsupported');

  const [pushMessage, setPushMessage] = useState<
    string | null
  >(null);

  const [pushBusy, setPushBusy] = useState(false);
  const [pushDisabling, setPushDisabling] = useState(false);

  /*
   * `Notification.permission` reste « granted » même après un
   * désabonnement : c'est une autorisation du navigateur, pas
   * un état d'abonnement. Sans ce second indicateur, un
   * appareil désabonné ne réafficherait jamais la bannière
   * d'activation et ses rappels resteraient silencieusement
   * sans destinataire.
   */

  const [subscribed, setSubscribed] = useState(false);

  /*
   * Les rappels voyagent par le profil : c'est lui qui
   * relie un appareil abonné à une tâche. Sans identifiant,
   * la planification n'a nulle part où aller — autant le
   * dire plutôt que de laisser une tâche datée ne jamais
   * sonner sans explication.
   */

  const [hasProfile, setHasProfile] = useState(true);

  /*
   * Édition de l'échéance d'une tâche existante — sans passer
   * par supprimer puis recréer, ce qui perdait le reste de la
   * tâche (et l'historique du rappel) pour un simple
   * changement d'heure.
   */

  const [editingId, setEditingId] = useState<string | null>(
    null
  );

  const [editDueDraft, setEditDueDraft] = useState('');

  const [editOffsetDraft, setEditOffsetDraft] =
    useState<ReminderOffset>('1h');

  /*
   * Miroir de la liste, lisible depuis une fonction
   * asynchrone démarrée plusieurs rendus plus tôt. Une
   * closure y verrait l'état du moment où elle a été créée ;
   * ici il faut celui d'après la réponse du serveur.
   */

  const todosRef = useRef<Todo[]>([]);

  /*
   * =======================================================
   * DATE — calculée après le montage et jamais pendant le
   * rendu serveur. Le serveur et le téléphone ne sont pas
   * forcément dans le même fuseau : afficher la date rendue
   * côté serveur provoquerait un décalage visible d'un jour
   * pour un utilisateur couché tard, et une erreur
   * d'hydratation React.
   * =======================================================
   */

  useEffect(() => {
    setToday(formatToday());

    const hour = new Date().getHours();
    setGreeting(hour >= 5 && hour < 12 ? 'Bonjour' : hour >= 12 && hour < 18 ? 'Bon après-midi' : 'Bonsoir');
  }, [visit]);

  /* Le Hub reste ouvert des jours sur un téléphone : sans ça,
     il gardait le bonjour, la météo et la une de la veille. */
  useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5 * 60 * 1000) return;
      last = Date.now();
      setVisit((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  /*
   * =======================================================
   * MÉTÉO — la position est demandée une seule fois puis
   * conservée. Redemander à chaque ouverture ferait
   * réapparaître la fenêtre d'autorisation du navigateur et
   * consommerait le GPS pour rien.
   * =======================================================
   */

  useEffect(() => {
    let cancelled = false;

    const fetchFor = async (
      lat: number,
      lon: number
    ) => {
      try {
        const res = await fetch(
          `/api/weather?lat=${lat}&lon=${lon}`
        );

        if (!res.ok) throw new Error('meteo');

        const data = await res.json();

        if (!cancelled) {
          setWeather(data);
        }
      } catch {
        // Sans météo, la ligne n'affiche que la date.
      }
    };

    let stored: { lat: number; lon: number } | null =
      null;

    try {
      const raw = localStorage.getItem(COORDS_KEY);
      if (raw) stored = JSON.parse(raw);
    } catch {
      stored = null;
    }

    if (
      stored &&
      Number.isFinite(stored.lat) &&
      Number.isFinite(stored.lon)
    ) {
      fetchFor(stored.lat, stored.lon);
      return () => {
        cancelled = true;
      };
    }

    /*
     * Sans position (refus, navigateur sans GPS), on n'affiche
     * plus un message d'erreur à la place de la météo : on
     * prend celle de la maison, comme l'app iOS.
     */

    if (!navigator.geolocation) {
      fetchFor(HOME.lat, HOME.lon);
      return () => {
        cancelled = true;
      };
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;

        try {
          localStorage.setItem(
            COORDS_KEY,
            JSON.stringify({ lat, lon })
          );
        } catch {
          // localStorage indisponible
        }

        fetchFor(lat, lon);
      },
      () => {
        if (!cancelled) fetchFor(HOME.lat, HOME.lon);
      },
      { timeout: 8000, maximumAge: 600000 }
    );

    return () => {
      cancelled = true;
    };
  }, [visit]);

  /*
   * =======================================================
   * TÂCHES — lues au montage, puis réécrites à chaque
   * changement. `todosReady` évite d'écraser la liste
   * enregistrée par le tableau vide du tout premier rendu.
   * =======================================================
   */

  useEffect(() => {
    try {
      const raw = localStorage.getItem(TODOS_KEY);

      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setTodos(parsed);
      }
    } catch {
      // localStorage indisponible
    }

    setTodosReady(true);
  }, []);

  useEffect(() => {
    todosRef.current = todos;

    if (!todosReady) return;

    try {
      localStorage.setItem(
        TODOS_KEY,
        JSON.stringify(todos)
      );
    } catch {
      // localStorage indisponible
    }
  }, [todos, todosReady]);

  /*
   * =======================================================
   * NOTIFICATIONS — état lu au montage, et service worker
   * enregistré au passage. L'enregistrement est sans effet
   * tant qu'aucune autorisation n'est accordée ; le faire
   * tôt évite une attente au moment du premier clic.
   * =======================================================
   */

  /*
   * Le drapeau d'abonnement vit à la fois en mémoire et dans
   * le stockage local : la mémoire pour le rendu immédiat, le
   * stockage pour survivre à un rechargement de la page — sans
   * lui, chaque nouvelle visite oublierait un désabonnement et
   * ferait réapparaître un appareil qui ne devrait plus sonner.
   */

  const markSubscribed = (value: boolean) => {
    setSubscribed(value);

    try {
      if (value) {
        localStorage.setItem(PUSH_SUB_KEY, '1');
      } else {
        localStorage.removeItem(PUSH_SUB_KEY);
      }
    } catch {
      // Rien : l'état vivra le temps de la visite.
    }
  };

  useEffect(() => {
    const state = getPushState();
    const code = getProfileCode();

    setPushState(state);
    setHasProfile(Boolean(code));

    try {
      setSubscribed(
        localStorage.getItem(PUSH_SUB_KEY) === '1'
      );
    } catch {
      // localStorage indisponible : on repartira de « non
      // abonné », quitte à redemander l'activation pour rien.
    }

    registerServiceWorker();

    /*
     * Ré-enregistrement silencieux quand l'autorisation est
     * déjà accordée.
     *
     * Un abonnement peut cesser d'être valide sans que rien
     * ne le signale : identifiant de profil changé (les
     * abonnements sont rangés par profil, le nouveau n'en a
     * aucun), abonnement purgé par le serveur après un 410,
     * ou renouvelé par le navigateur. Dans les trois cas
     * `Notification.permission` reste « granted », donc la
     * bannière ne réapparaît jamais et il n'existe aucun
     * moyen de rattraper le coup.
     *
     * Quand la permission est acquise,
     * `requestPermission()` répond sans rien afficher et
     * `getSubscription()` réutilise l'abonnement existant :
     * l'appel est inoffensif et idempotent.
     */

    if (state === 'granted' && code) {
      enablePush(code)
        .then((result) => {
          if (result.ok) markSubscribed(true);
        })
        .catch(() => {
          // Simple remise à niveau, rien à signaler
        });
    }
  }, []);

  /*
   * L'autorisation peut être accordée depuis les réglages du
   * téléphone, hors de l'application. Sans cette relecture au
   * retour au premier plan, la bannière continuerait de
   * réclamer une activation déjà faite.
   */

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        setPushState(getPushState());
        setHasProfile(Boolean(getProfileCode()));
      }
    };

    document.addEventListener(
      'visibilitychange',
      refresh
    );

    return () => {
      document.removeEventListener(
        'visibilitychange',
        refresh
      );
    };
  }, []);

  const activatePush = async () => {
    const code = getProfileCode();

    if (!code) {
      setPushMessage(
        'Choisis d’abord un identifiant de profil, dans Réglages, pour recevoir les rappels.'
      );
      return;
    }

    setPushBusy(true);
    setPushMessage(null);

    /*
     * Le `finally` n'est pas décoratif : `subscribe()`
     * rejette pour de bon quand la clé VAPID est mal formée
     * ou que Safari refuse, et sans lui le bouton resterait
     * bloqué sur « Activation… », désactivé, sans message —
     * plus aucun moyen de réessayer sans recharger la page,
     * et c'est justement le cas d'une mauvaise configuration.
     */

    try {
      const result = await enablePush(code);

      setPushState(result.state);

      if (!result.ok) {
        setPushMessage(
          result.error || 'Activation impossible.'
        );
        return;
      }

      markSubscribed(true);

      /*
       * Rattrapage des tâches déjà créées.
       *
       * Sans lui, l'ordre naturel des choses ne fonctionne
       * pas : on note un rendez-vous, la bannière propose
       * alors d'activer les notifications, on accepte — et
       * ce rendez-vous-là, justement, ne sonne jamais,
       * parce qu'aucun appareil n'était abonné quand il a
       * été planifié.
       */

      const pending = todos.filter(
        (t) =>
          !t.done && t.dueAt && t.dueAt > Date.now()
      );

      let scheduled = 0;
      let lastError: string | undefined;

      for (const todo of pending) {
        /*
         * On planifie AVANT d'annuler. La fiche du rappel
         * est réécrite par le nouvel envoi de toute façon,
         * si bien que l'annulation ne sert plus qu'à
         * retirer l'ancien message chez QStash. Dans
         * l'autre ordre, un échec de planification laissait
         * la tâche sans aucun rappel, là où elle en avait
         * peut-être un qui fonctionnait.
         */

        const { scheduleId, error } =
          await scheduleReminder(code, todo);

        if (!scheduleId) {
          lastError = error;
          continue;
        }

        if (todo.scheduleId) {
          await cancelReminder(
            code,
            todo.id,
            todo.scheduleId
          );
        }

        scheduled += 1;

        setTodos((prev) =>
          prev.map((t) =>
            t.id === todo.id ? { ...t, scheduleId } : t
          )
        );
      }

      /*
       * Le compte porte sur les rappels réellement posés,
       * pas sur les tentatives. L'abonnement peut très bien
       * réussir alors que la planification échoue — il
       * suffit que QStash ne soit pas configuré — et
       * annoncer « 2 tâches programmées » serait alors
       * faux, sur la seule chose qui compte ici.
       */

      setPushMessage(
        scheduled > 0
          ? `Rappels activés — ${scheduled} tâche${
              scheduled > 1 ? 's' : ''
            } programmée${scheduled > 1 ? 's' : ''}.`
          : pending.length > 0
          ? `Rappels activés, mais la programmation a échoué${
              lastError ? ` : ${lastError}` : '.'
            } L’export calendrier reste disponible sur chaque tâche.`
          : 'Rappels activés sur cet appareil.'
      );
    } catch {
      setPushMessage(
        'Activation impossible. Réessaie dans un instant.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  /*
   * Désabonne cet appareil sans toucher aux tâches ni à leurs
   * échéances : seule la notification s'arrête, l'export
   * calendrier reste disponible comme recours.
   */

  const deactivatePush = async () => {
    const code = getProfileCode();

    if (!code) return;

    setPushDisabling(true);
    setPushMessage(null);

    try {
      const ok = await disablePush(code);

      if (ok) {
        markSubscribed(false);
        setPushMessage(
          'Notifications désactivées sur cet appareil.'
        );
      } else {
        setPushMessage(
          'Désactivation impossible. Réessaie dans un instant.'
        );
      }
    } finally {
      setPushDisabling(false);
    }
  };

  /*
   * =======================================================
   * PLANIFICATION
   *
   * Le serveur est prévenu après coup, jamais avant :
   * l'ajout d'une tâche doit se voir immédiatement, même
   * hors réseau. Si la planification échoue, la tâche et sa
   * date existent quand même — seule la notification
   * manque, et l'export calendrier reste là pour ça.
   * =======================================================
   */

  const planReminder = async (todo: Todo) => {
    const code = getProfileCode();

    if (!code || !todo.dueAt) return;

    const { scheduleId, error } = await scheduleReminder(
      code,
      todo
    );

    if (!scheduleId) {
      /*
       * L'échec est dit, mais sans interrompre : la tâche
       * est créée, sa date s'affiche, et le bouton
       * calendrier reste là. Seule la notification manque.
       */

      if (error) {
        setPushMessage(`Rappel non programmé : ${error}`);
      }

      return;
    }

    /*
     * La planification part sans être attendue, pour que
     * l'ajout d'une tâche reste instantané. Le prix à payer
     * est cette fenêtre : ajouter une tâche puis la
     * supprimer aussitôt, et la réponse du serveur arrive
     * après la suppression — recréant une fiche de rappel
     * pour une tâche qui n'existe plus, qui sonnerait le
     * jour dit.
     *
     * D'où la relecture de l'état courant plutôt que de
     * `todo`, figé au moment de l'appel.
     */

    const current = todosRef.current.find(
      (t) => t.id === todo.id
    );

    if (!current || current.done) {
      cancelReminder(code, todo.id, scheduleId);
      return;
    }

    setTodos((prev) =>
      prev.map((t) =>
        t.id === todo.id ? { ...t, scheduleId } : t
      )
    );
  };

  const dropReminder = (todo: Todo) => {
    const code = getProfileCode();

    if (!code || !todo.dueAt) return;

    cancelReminder(code, todo.id, todo.scheduleId);
  };

  /*
   * =======================================================
   * ÉDITION D'UNE ÉCHÉANCE EXISTANTE
   *
   * Avant, changer l'heure d'un rendez-vous voulait dire
   * supprimer la tâche et en recréer une — perdant au passage
   * le fait qu'elle avait déjà sonné une fois, ou simplement
   * obligeant à retaper le texte. Le même panneau que pour une
   * nouvelle tâche sert ici, mais ciblé sur une tâche
   * existante via `editingId`.
   * =======================================================
   */

  const startEdit = (todo: Todo) => {
    setEditingId(todo.id);

    if (todo.dueAt) {
      setEditDueDraft(toLocalInputValue(todo.dueAt));
      setEditOffsetDraft(todo.offset || 'at');
      return;
    }

    const tomorrow = new Date();

    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);

    setEditDueDraft(toLocalInputValue(tomorrow.getTime()));
    setEditOffsetDraft('1h');
  };

  const cancelEdit = () => setEditingId(null);

  const saveEdit = async () => {
    const id = editingId;

    if (!id) return;

    const todo = todosRef.current.find((t) => t.id === id);

    if (!todo) {
      setEditingId(null);
      return;
    }

    const parsed = editDueDraft
      ? new Date(editDueDraft).getTime()
      : NaN;

    const hasNextDue = Number.isFinite(parsed);

    const updated: Todo = {
      ...todo,
      dueAt: hasNextDue ? parsed : undefined,
      offset: hasNextDue ? editOffsetDraft : undefined,
      scheduleId: undefined,
    };

    setTodos((prev) =>
      prev.map((t) => (t.id === id ? updated : t))
    );

    setEditingId(null);

    const code = getProfileCode();
    const previousScheduleId = todo.scheduleId;

    /*
     * Même ordre qu'ailleurs dans ce fichier : on planifie
     * avant d'annuler. Un échec de planification laisse ainsi
     * l'ancien rappel actif plutôt que de tout perdre.
     */

    if (hasNextDue && code) {
      const { scheduleId, error } = await scheduleReminder(
        code,
        updated
      );

      if (scheduleId) {
        if (previousScheduleId) {
          cancelReminder(code, id, previousScheduleId);
        }

        setTodos((prev) =>
          prev.map((t) =>
            t.id === id ? { ...t, scheduleId } : t
          )
        );
      } else if (error) {
        setPushMessage(`Rappel non programmé : ${error}`);
      }
    } else if (previousScheduleId && code) {
      cancelReminder(code, id, previousScheduleId);
    }
  };

  /* Retire l'échéance d'un coup, sans passer par le champ de
     date — plus sûr que de compter sur un champ vidé à la
     main, capricieux sur Safari iOS. */

  const removeEditDue = () => {
    const id = editingId;

    if (!id) return;

    const todo = todosRef.current.find((t) => t.id === id);

    if (!todo) {
      setEditingId(null);
      return;
    }

    const updated: Todo = {
      ...todo,
      dueAt: undefined,
      offset: undefined,
      scheduleId: undefined,
    };

    setTodos((prev) =>
      prev.map((t) => (t.id === id ? updated : t))
    );

    setEditingId(null);

    const code = getProfileCode();

    if (todo.scheduleId && code) {
      cancelReminder(code, id, todo.scheduleId);
    }
  };

  const addTodo = () => {
    const text = draft.trim();

    if (!text) return;

    /*
     * `datetime-local` rend une chaîne sans fuseau
     * (« 2026-08-25T10:30 »). `new Date()` l'interprète en
     * heure locale, ce qui est exactement ce qu'on veut :
     * 10 h 30 chez la pédiatre, pas 10 h 30 UTC.
     */

    const dueAt =
      showDue && dueDraft
        ? new Date(dueDraft).getTime()
        : undefined;

    const todo: Todo = {
      id:
        Date.now().toString(36) +
        Math.random().toString(36).slice(2, 6),
      text,
      done: false,
      ...(dueAt && Number.isFinite(dueAt)
        ? { dueAt, offset: offsetDraft }
        : {}),
    };

    setTodos((prev) => [...prev, todo]);

    setDraft('');
    setDueDraft('');
    setShowDue(false);

    if (todo.dueAt) planReminder(todo);

    inputRef.current?.focus();
  };

  /*
   * Cocher une tâche annule son rappel : personne ne veut
   * être notifié d'un rendez-vous déjà honoré. Décocher le
   * replanifie, à condition que l'heure ne soit pas passée.
   */

  const toggleTodo = (id: string) => {
    const todo = todos.find((t) => t.id === id);

    if (!todo) return;

    const nextDone = !todo.done;

    setTodos((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, done: nextDone } : t
      )
    );

    if (!todo.dueAt) return;

    if (nextDone) {
      dropReminder(todo);
    } else if (todo.dueAt > Date.now()) {
      planReminder(todo);
    }
  };

  const removeTodo = (id: string) => {
    const todo = todos.find((t) => t.id === id);

    if (todo?.dueAt) dropReminder(todo);

    setTodos((prev) =>
      prev.filter((t) => t.id !== id)
    );
  };

  /*
   * Export vers le Calendrier. Le fichier est fabriqué dans
   * le navigateur et ouvert directement : sur iOS, cela
   * déclenche la fiche « Ajouter au calendrier », d'où
   * l'alarme partira quoi qu'il arrive du côté du push.
   */

  const exportIcs = (todo: Todo) => {
    if (!todo.dueAt) return;

    /*
     * Le fichier est demandé au serveur plutôt que fabriqué
     * ici. Un lien `download` vers un blob est ignoré par
     * iOS dans une application installée sur l'écran
     * d'accueil — soit exactement le cas où ce bouton sert
     * de recours si le push n'a pas fonctionné.
     *
     * L'heure d'alarme est calculée ici, dans le bon
     * fuseau, et transmise au serveur qui vit en UTC.
     */

    const params = new URLSearchParams({
      id: todo.id,
      text: todo.text,
      due: String(todo.dueAt),
      fire: String(
        computeFireAt(todo.dueAt, todo.offset || 'at')
      ),
    });

    window.location.href = `/api/reminders/ics?${params.toString()}`;
  };

  const remaining = todos.filter((t) => !t.done).length;

  /*
   * Les tâches datées d'abord, dans l'ordre de l'échéance ;
   * les autres après, dans leur ordre d'ajout. Une liste où
   * le rendez-vous de demain se retrouve sous « penser à
   * arroser » n'aide personne.
   */

  const ordered = [...todos].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;

    if (a.dueAt && b.dueAt) return a.dueAt - b.dueAt;
    if (a.dueAt) return -1;
    if (b.dueAt) return 1;

    return 0;
  });

  const hasDated = todos.some(
    (t) => t.dueAt && !t.done
  );

  return (
    <main className="page hub-page">

      <header className="hub-header ios-home-header">

        <div>
          <h1 className="ios-large-title">{greeting}</h1>
          <button
            type="button"
            className="day-line"
            onClick={() => setWeatherOpen(true)}
            disabled={!weather}
            aria-label={
              weather
                ? `${today}, ${weather.temperature} degrés, ${weather.label}. Voir la météo`
                : undefined
            }
          >
            <span>{today || ' '}</span>
            {weather && (
              <>
                <span>·</span>
                <strong>
                  {weather.icon} {weather.temperature}°
                </strong>
                <span className="ios-chevron">›</span>
              </>
            )}
          </button>
        </div>

        <Link href="/reglages" className="ios-circle-button" aria-label="Réglages">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Zm8.4 4.6-1.7-.4a6.9 6.9 0 0 1-.6 1.5l.9 1.5a.9.9 0 0 1-.1 1.1l-1.2 1.2a.9.9 0 0 1-1.1.1l-1.5-.9c-.5.3-1 .5-1.5.6l-.4 1.7a.9.9 0 0 1-.9.7h-1.7a.9.9 0 0 1-.9-.7l-.4-1.7a6.9 6.9 0 0 1-1.5-.6l-1.5.9a.9.9 0 0 1-1.1-.1l-1.2-1.2a.9.9 0 0 1-.1-1.1l.9-1.5a6.9 6.9 0 0 1-.6-1.5l-1.7-.4a.9.9 0 0 1-.7-.9v-1.7c0-.4.3-.8.7-.9l1.7-.4c.1-.5.3-1 .6-1.5l-.9-1.5a.9.9 0 0 1 .1-1.1l1.2-1.2a.9.9 0 0 1 1.1-.1l1.5.9c.5-.3 1-.5 1.5-.6l.4-1.7c.1-.4.5-.7.9-.7h1.7c.4 0 .8.3.9.7l.4 1.7c.5.1 1 .3 1.5.6l1.5-.9a.9.9 0 0 1 1.1.1l1.2 1.2c.3.3.4.7.1 1.1l-.9 1.5c.3.5.5 1 .6 1.5l1.7.4c.4.1.7.5.7.9v1.7c0 .4-.3.8-.7.9Z" />
          </svg>
        </Link>

      </header>

      {weather && weatherOpen && (
        <WeatherSheet weather={weather} onClose={() => setWeatherOpen(false)} />
      )}

      <FrontPage visit={visit} />

      <ResumeStrip visit={visit} />

      {/* ---------------------------------------------
          TÂCHES
          --------------------------------------------- */}

      <section className="hub-tile">

        <div className="hub-tile-head">

          <span className="hub-tile-label">
            À FAIRE
          </span>

          {remaining > 0 && (
            <span className="count-badge">
              {remaining}
            </span>
          )}

        </div>

        <div className="todo-input-row">

          <input
            ref={inputRef}
            className="todo-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addTodo();
            }}
            placeholder="Ajouter une tâche"
          />

          <button
            type="button"
            className={
              showDue
                ? 'todo-when is-active'
                : 'todo-when'
            }
            onClick={() => {
              /*
               * Ouvrir sur un champ vide obligerait à
               * composer une date complète au clavier
               * numérique pour la moitié des cas. Demain 9 h
               * est le point de départ le plus souvent juste,
               * et se corrige d'un geste.
               */

              if (!showDue && !dueDraft) {
                const tomorrow = new Date();

                tomorrow.setDate(tomorrow.getDate() + 1);
                tomorrow.setHours(9, 0, 0, 0);

                setDueDraft(
                  toLocalInputValue(tomorrow.getTime())
                );
              }

              setShowDue(!showDue);
            }}
            aria-label="Ajouter une échéance"
            aria-pressed={showDue}
          >
            ◷
          </button>

          <button
            type="button"
            className="todo-add"
            onClick={addTodo}
            disabled={draft.trim().length === 0}
            aria-label="Ajouter"
          >
            +
          </button>

        </div>

        {showDue && (
          <div className="todo-due-panel">

            <label className="todo-due-field">

              <span>Échéance</span>

              <input
                type="datetime-local"
                value={dueDraft}
                onChange={(e) =>
                  setDueDraft(e.target.value)
                }
              />

            </label>

            <div className="todo-offset-row">

              {OFFSETS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={
                    offsetDraft === option.value
                      ? 'todo-offset is-active'
                      : 'todo-offset'
                  }
                  onClick={() =>
                    setOffsetDraft(option.value)
                  }
                >
                  {option.label}
                </button>
              ))}

            </div>

          </div>
        )}

        {/*
          La bannière n'apparaît qu'une fois une tâche datée
          créée. Réclamer l'autorisation d'envoyer des
          notifications avant qu'il y ait quoi que ce soit à
          notifier est le meilleur moyen de se la faire
          refuser définitivement.
        */}

        {hasDated &&
          (!hasProfile ||
            pushState !== 'granted' ||
            !subscribed) && (
            <div className="todo-push-banner">

              <p>
                {!hasProfile
                  ? 'Les rappels ont besoin d’un identifiant de profil : choisis-en un dans Réglages.'
                  : pushState === 'needs-install'
                  ? 'Pour être prévenu, ajoute le Hub à ton écran d’accueil : Partager, puis « Sur l’écran d’accueil ».'
                  : pushState === 'denied'
                  ? 'Notifications refusées. Réactive-les dans Réglages, puis reviens ici.'
                  : pushState === 'unsupported'
                  ? 'Ce navigateur ne gère pas les notifications. L’export calendrier reste disponible sur chaque tâche.'
                  : 'Active les notifications pour recevoir tes rappels.'}
              </p>

              {hasProfile &&
                (pushState === 'default' ||
                  (pushState === 'granted' &&
                    !subscribed)) && (
                  <button
                    type="button"
                    className="todo-push-button"
                    onClick={activatePush}
                    disabled={pushBusy}
                  >
                    {pushBusy ? 'Activation…' : 'Activer'}
                  </button>
                )}

            </div>
          )}

        {pushMessage && (
          <p className="todo-push-message">
            {pushMessage}
          </p>
        )}

        {/*
          Contrôle de désabonnement — volontairement discret et
          hors de la bannière, qui ne parle qu'à qui n'est pas
          encore activé. Visible dès que l'appareil est
          effectivement abonné, pas seulement quand il y a une
          tâche datée : on doit pouvoir se désabonner même s'il
          n'y a rien à faire sonner pour l'instant.
        */}

        {hasProfile && pushState === 'granted' && subscribed && (
          <button
            type="button"
            className="todo-push-unsub"
            onClick={deactivatePush}
            disabled={pushDisabling}
          >
            {pushDisabling
              ? 'Désactivation…'
              : 'Désactiver les notifications sur cet appareil'}
          </button>
        )}

        {todos.length === 0 ? (
          <p className="todo-empty">
            Rien de prévu pour l&apos;instant.
          </p>
        ) : (
          <ul className="todo-list">

            {ordered.flatMap((todo) => {
              const row = (
                <li
                  key={todo.id}
                  className={
                    todo.done
                      ? 'todo-row is-done'
                      : 'todo-row'
                  }
                >

                  <button
                    type="button"
                    className="todo-check"
                    onClick={() => toggleTodo(todo.id)}
                    aria-label={
                      todo.done
                        ? 'Marquer comme à faire'
                        : 'Marquer comme fait'
                    }
                  >
                    {todo.done ? '✓' : ''}
                  </button>

                  <span className="todo-body">

                    <span className="todo-text">
                      {todo.text}
                    </span>

                    {todo.dueAt && (
                      <span
                        className={
                          !todo.done &&
                          isOverdue(todo.dueAt)
                            ? 'todo-due is-late'
                            : 'todo-due'
                        }
                      >
                        {formatDue(todo.dueAt)}
                        <em>
                          {offsetLabel(todo.offset)}
                        </em>
                      </span>
                    )}

                  </span>

                  <button
                    type="button"
                    className={
                      editingId === todo.id
                        ? 'todo-edit is-active'
                        : 'todo-edit'
                    }
                    onClick={() =>
                      editingId === todo.id
                        ? cancelEdit()
                        : startEdit(todo)
                    }
                    aria-label="Modifier l’échéance"
                    aria-pressed={editingId === todo.id}
                    title={
                      todo.dueAt
                        ? 'Modifier l’échéance'
                        : 'Ajouter une échéance'
                    }
                  >
                    ◷
                  </button>

                  {todo.dueAt && (
                    <button
                      type="button"
                      className="todo-ics"
                      onClick={() => exportIcs(todo)}
                      aria-label="Ajouter au calendrier"
                      title="Ajouter au calendrier"
                    >
                      ▦
                    </button>
                  )}

                  <button
                    type="button"
                    className="todo-remove"
                    onClick={() => removeTodo(todo.id)}
                    aria-label="Supprimer"
                  >
                    ✕
                  </button>

                </li>
              );

              if (editingId !== todo.id) return [row];

              const edit = (
                <li
                  key={`${todo.id}-edit`}
                  className="todo-edit-row"
                >

                  <div className="todo-due-panel">

                    <label className="todo-due-field">

                      <span>Échéance</span>

                      <input
                        type="datetime-local"
                        value={editDueDraft}
                        onChange={(e) =>
                          setEditDueDraft(e.target.value)
                        }
                      />

                    </label>

                    <div className="todo-offset-row">

                      {OFFSETS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          className={
                            editOffsetDraft === option.value
                              ? 'todo-offset is-active'
                              : 'todo-offset'
                          }
                          onClick={() =>
                            setEditOffsetDraft(option.value)
                          }
                        >
                          {option.label}
                        </button>
                      ))}

                    </div>

                    <div className="todo-edit-actions">

                      {todo.dueAt && (
                        <button
                          type="button"
                          className="todo-edit-remove"
                          onClick={removeEditDue}
                        >
                          Retirer la date
                        </button>
                      )}

                      <button
                        type="button"
                        className="todo-edit-cancel"
                        onClick={cancelEdit}
                      >
                        Annuler
                      </button>

                      <button
                        type="button"
                        className="todo-edit-save"
                        onClick={saveEdit}
                      >
                        Enregistrer
                      </button>

                    </div>

                  </div>

                </li>
              );

              return [row, edit];
            })}

          </ul>
        )}

      </section>

    </main>
  );
}
