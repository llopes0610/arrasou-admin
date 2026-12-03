"use client";



import {

  useCallback,

  useEffect,

  useMemo,

  useRef,

  useState,

} from "react";



import FullCalendar, {

  type CalendarRef,

  type EventClickInfo,

} from "@fullcalendar/react";



import dayGridPlugin from "@fullcalendar/react/daygrid";

import timeGridPlugin from "@fullcalendar/react/timegrid";

import interactionPlugin from "@fullcalendar/react/interaction";

import classicThemePlugin from "@fullcalendar/react/themes/classic";



import "@fullcalendar/react/skeleton.css";

import "@fullcalendar/react/themes/classic/theme.css";

import "@fullcalendar/react/themes/classic/palette.css";



import {
  Ban,
  CalendarDays,
  Loader2,
  Plus,
} from "lucide-react";



import { createClient } from "@/lib/supabase/client";



import NewAppointmentModal from "./NewAppointmentModal";

import AppointmentDetailsModal from "./AppointmentDetailsModal";

import ScheduleBlockModal, {
  type ScheduleBlock,
} from "./ScheduleBlockModal";



/* ============================================================

   TIPOS

============================================================ */



type AgendaCalendarProps = {

  currentUserRole:

    | "admin"

    | "professional";

  isReceptionist: boolean;

};



const APPOINTMENTS_PAGE_SIZE = 1000;

/*
 * Bloqueios carregados a partir de N dias atrás:
 * os antigos não interessam mais na agenda.
 */
const BLOCKS_LOOKBACK_DAYS = 60;

const BLOCK_COLORS = {
  backgroundColor: "#E7E5E4",
  borderColor: "#78716C",
  textColor: "#292524",
};



type AppointmentStatus =

  | "scheduled"

  | "confirmed"

  | "completed"

  | "canceled"

  | "no_show";



type CalendarDateClickInfo = {

  dateStr: string;

};



type ClientRelation = {

  id: string;

  full_name: string;

  phone: string | null;

};



type ProfessionalRelation = {

  id: string;

  display_name: string;

};



type SupabaseRelation<T> =

  | T

  | T[]

  | null;



function getRelation<T>(

  relation: SupabaseRelation<T>

): T | null {

  if (!relation) {

    return null;

  }



  if (Array.isArray(relation)) {

    return relation[0] ?? null;

  }



  return relation;

}



type AppointmentServiceRelation = {

  id: string;

  service_name: string;



  unit_price:

    | number

    | string;

};



type AppointmentRow = {

  id: string;



  start_at: string;

  end_at: string;



  status:

    AppointmentStatus;



  notes:

    | string

    | null;



  deposit_amount:

    | number

    | string

    | null;



  clients:

    SupabaseRelation<ClientRelation>;



  professionals:

    SupabaseRelation<ProfessionalRelation>;



  appointment_services:

    | AppointmentServiceRelation[]

    | null;

};



type CalendarEvent = {

  id: string;



  title: string;



  start: string;

  end: string;



  backgroundColor: string;

  borderColor: string;

  textColor: string;



  extendedProps: {

    status:

      AppointmentStatus;



    clientName:

      string;



    clientPhone:

      | string

      | null;



    professionalName:

      string;



    serviceName:

      string;



    price:

      number;



    /*
     * Sinal pago pela cliente (null = sem sinal).
     */
    depositAmount:

      | number

      | null;

  };

};



/* ============================================================

   COMPONENTE

============================================================ */



export default function AgendaCalendar({

  currentUserRole,

  isReceptionist,

}: AgendaCalendarProps) {

  const supabase =

    useMemo(

      () =>

        createClient(),

      []

    );



  const calendarRef =

    useRef<CalendarRef | null>(

      null

    );



  const calendarContainerRef =

    useRef<HTMLDivElement | null>(

      null

    );



  /* ==========================================================

     RESPONSIVIDADE

  ========================================================== */



  const [

    isMobile,

    setIsMobile,

  ] =

    useState(false);



  /*

   * Detectamos a largura real do container,

   * não apenas a largura da janela.

   *

   * Isso funciona melhor porque no desktop

   * existe sidebar.

   */

  useEffect(() => {

    const element =

      calendarContainerRef.current;



    if (!element) {

      return;

    }



    const observer =

      new ResizeObserver(

        (

          entries

        ) => {

          const width =

            entries[0]

              ?.contentRect

              .width ?? 0;



          setIsMobile(

            width < 768

          );

        }

      );



    observer.observe(

      element

    );



    return () => {

      observer.disconnect();

    };

  }, []);



  /*

   * Se atravessarmos o breakpoint,

   * mudamos a visualização.

   *

   * FullCalendar v7 usa changeView().

   */

  useEffect(() => {

    const calendarApi =

      calendarRef.current?.getApi();



    if (!calendarApi) {

      return;

    }



    const currentView =

      calendarApi.view.type;



    if (

      isMobile &&

      currentView ===

        "timeGridWeek"

    ) {

      calendarApi.changeView(

        "timeGridDay"

      );



      return;

    }



    /*

     * Ao voltar ao desktop:

     *

     * se estivermos em Dia por causa

     * do comportamento responsivo,

     * voltamos para Semana.

     */

    if (

      !isMobile &&

      currentView ===

        "timeGridDay"

    ) {

      calendarApi.changeView(

        "timeGridWeek"

      );

    }

  }, [

    isMobile,

  ]);



  /* ==========================================================

     EVENTOS

  ========================================================== */



  const [

    events,

    setEvents,

  ] =

    useState<

      CalendarEvent[]

    >([]);



  const [

    loading,

    setLoading,

  ] =

    useState(true);



  /* ==========================================================

     NOVO AGENDAMENTO

  ========================================================== */



  const [

    newAppointmentOpen,

    setNewAppointmentOpen,

  ] =

    useState(false);



  const [

    selectedDate,

    setSelectedDate,

  ] =

    useState<

      string | null

    >(null);



  /* ==========================================================

     DETALHES

  ========================================================== */



  const [

    selectedAppointmentId,

    setSelectedAppointmentId,

  ] =

    useState<

      string | null

    >(null);



  const [

    appointmentDetailsOpen,

    setAppointmentDetailsOpen,

  ] =

    useState(false);



  /* ==========================================================

     CARREGAR AGENDA

  ========================================================== */



  const loadAppointments =

    useCallback(

      async () => {

        setLoading(

          true

        );



        try {

          /*
           * O Supabase devolve no máximo 1000 linhas por consulta.
           * Buscamos em páginas para não cortar os agendamentos
           * mais futuros. Cancelados não aparecem no calendário.
           */
          const rows: AppointmentRow[] = [];

          for (
            let from = 0;
            ;
            from += APPOINTMENTS_PAGE_SIZE
          ) {
            const {
              data,
              error,
            } =
              await supabase
                .from(
                  "appointments"
                )
                .select(`
                  id,
                  start_at,
                  end_at,
                  status,
                  notes,
                  deposit_amount,

                  clients (
                    id,
                    full_name,
                    phone
                  ),

                  professionals (
                    id,
                    display_name
                  ),

                  appointment_services (
                    id,
                    service_name,
                    unit_price
                  )
                `)
                .neq(
                  "status",
                  "canceled"
                )
                .order(
                  "start_at",
                  {
                    ascending:
                      true,
                  }
                )
                .order(
                  "id",
                  {
                    ascending:
                      true,
                  }
                )
                .range(
                  from,
                  from +
                    APPOINTMENTS_PAGE_SIZE -
                    1
                );

            if (error) {
              throw error;
            }

            const page =
              (
                data ??
                []
              ) as unknown as AppointmentRow[];

            rows.push(
              ...page
            );

            if (
              page.length <
              APPOINTMENTS_PAGE_SIZE
            ) {
              break;
            }
          }



          const mappedEvents:

            CalendarEvent[] =

            rows.map(

              (

                appointment

              ) => {

                const client =

                  getRelation(

                    appointment.clients

                  );



                const professional =

                  getRelation(

                    appointment.professionals

                  );



                const service =

                  appointment

                    .appointment_services?.[0] ??

                  null;



                const clientName =

                  client?.full_name ??

                  "Cliente";



                const professionalName =

                  professional?.display_name ??

                  "Profissional";



                const serviceName =

                  service?.service_name ??

                  "Atendimento";



                const colors =

                  getAppointmentColors(

                    appointment.status,

                    professionalName

                  );



                return {

                  id:

                    appointment.id,



                  title:

                    (currentUserRole ===

                    "admin" || isReceptionist)

                      ? `${clientName} • ${professionalName}`

                      : clientName,



                  start:

                    appointment.start_at,



                  end:

                    appointment.end_at,



                  ...colors,



                  extendedProps: {

                    status:

                      appointment.status,



                    clientName,



                    clientPhone:

                      client?.phone ??

                      null,



                    professionalName,



                    serviceName,



                    price:

                      Number(

                        service?.unit_price ??

                          0

                      ),



                    depositAmount:

                      appointment.deposit_amount ==
                      null

                        ? null

                        : Number(
                            appointment.deposit_amount
                          ),

                  },

                };

              }

            );



          setEvents(

            mappedEvents

          );

        } catch (

          error

        ) {

          console.error(

            "Erro ao carregar agenda:",

            error

          );



          setEvents(

            []

          );

        } finally {

          setLoading(

            false

          );

        }

      },

      [

        currentUserRole,

        isReceptionist,

        supabase,

      ]

    );



    useEffect(() => {

    void loadAppointments();

  }, [

    loadAppointments,

  ]);



  /* ==========================================================

     BLOQUEIOS DE HORÁRIO

  ========================================================== */

  const [
    blocks,
    setBlocks,
  ] =
    useState<
      ScheduleBlock[]
    >([]);

  const [
    blockModalOpen,
    setBlockModalOpen,
  ] =
    useState(false);

  const [
    selectedBlock,
    setSelectedBlock,
  ] =
    useState<
      ScheduleBlock | null
    >(null);

  const loadBlocks =
    useCallback(
      async () => {
        setBlocks(
          await fetchScheduleBlocks(
            supabase
          )
        );
      },
      [
        supabase,
      ]
    );

  useEffect(() => {
    let cancelled = false;

    void fetchScheduleBlocks(
      supabase
    ).then(
      (rows) => {
        if (!cancelled) {
          setBlocks(rows);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [
    supabase,
  ]);

  const calendarEvents =
    useMemo(
      () => [
        ...events,
        ...blocks.map(
          (block) => ({
            id: `block-${block.id}`,
            title:
              `Bloqueado • ${block.professionalName}`,
            start:
              block.startAt,
            end:
              block.endAt,
            ...BLOCK_COLORS,
            extendedProps: {
              kind:
                "block" as const,
              blockId:
                block.id,
              professionalName:
                block.professionalName,
              reason:
                block.reason,
            },
          })
        ),
      ],
      [
        events,
        blocks,
      ]
    );

  function handleNewBlock() {
    setSelectedBlock(null);
    setBlockModalOpen(true);
  }

  function handleCloseBlockModal() {
    setBlockModalOpen(false);
    setSelectedBlock(null);
  }




  /* ==========================================================

     CLIQUE EM HORÁRIO

  ========================================================== */



  function handleDateClick(

    info:

      CalendarDateClickInfo

  ) {

    setSelectedDate(

      info.dateStr

    );



    setNewAppointmentOpen(

      true

    );

  }



  /* ==========================================================

     CLIQUE EM EVENTO

  ========================================================== */



    function handleEventClick(

    info:

      EventClickInfo

  ) {

    if (
      info.event.extendedProps.kind ===
      "block"
    ) {
      setSelectedBlock(
        blocks.find(
          (block) =>
            block.id ===
            info.event.extendedProps.blockId
        ) ?? null
      );

      setBlockModalOpen(true);

      return;
    }


    setSelectedAppointmentId(

      info.event.id

    );



    setAppointmentDetailsOpen(

      true

    );

  }



  /* ==========================================================

     NOVO

  ========================================================== */



  function handleNewAppointment() {

    setSelectedDate(

      null

    );



    setNewAppointmentOpen(

      true

    );

  }



  /* ==========================================================

     FECHAR MODAIS

  ========================================================== */



  function handleCloseNewAppointment() {

    setNewAppointmentOpen(

      false

    );



    setSelectedDate(

      null

    );

  }



  function handleCloseDetails() {

    setAppointmentDetailsOpen(

      false

    );



    setSelectedAppointmentId(

      null

    );

  }



  /* ==========================================================

     NAVEGAÇÃO MOBILE

  ========================================================== */



  function getCalendarApi() {

    return calendarRef

      .current

      ?.getApi();

  }



  function goPrevious() {

    getCalendarApi()

      ?.prev();

  }



  function goNext() {

    getCalendarApi()

      ?.next();

  }



  function goToday() {

    getCalendarApi()

      ?.today();

  }



  function changeMobileView(

    view:

      | "dayGridMonth"

      | "timeGridDay"

  ) {

    getCalendarApi()

      ?.changeView(

        view

      );

  }



  /* ==========================================================

     APLICAR CORES DOS CARDS



     O tema Classic do FullCalendar pode sobrescrever

     as cores configuradas no objeto do evento.

     Por isso aplicamos também as variáveis CSS e estilos

     diretamente no elemento renderizado.

  ========================================================== */



  function handleEventDidMount(

    info: {

      el: HTMLElement;



      event: {

        extendedProps:

          Record<

            string,

            unknown

          >;

      };

    }

  ) {

    const props =

      info.event.extendedProps as

        CalendarEvent["extendedProps"];



        const colors =
      info.event.extendedProps.kind ===
      "block"
        ? BLOCK_COLORS
        : getAppointmentColors(
            props.status,
            props.professionalName
          );

    info.el.style.setProperty(

      "--fc-event-bg-color",

      colors.backgroundColor

    );



    info.el.style.setProperty(

      "--fc-event-border-color",

      colors.borderColor

    );



    info.el.style.setProperty(

      "--fc-event-text-color",

      colors.textColor

    );



    info.el.style.setProperty(

      "background-color",

      colors.backgroundColor,

      "important"

    );



    info.el.style.setProperty(

      "border-color",

      colors.borderColor,

      "important"

    );



    info.el.style.setProperty(

      "color",

      colors.textColor,

      "important"

    );

  }



  /* ==========================================================

     RENDER

  ========================================================== */



  return (

    <>

      <div

        ref={

          calendarContainerRef

        }

        className="

          overflow-hidden

          rounded-2xl

          border

          border-black/10

          bg-white

          shadow-sm

        "

      >

        {/* ==================================================

            HEADER

        =================================================== */}



        <div

          className="

            border-b

            border-black/10

            p-4



            sm:p-5

          "

        >

          <div

            className="

              flex

              flex-col

              gap-4



              md:flex-row

              md:items-center

              md:justify-between

            "

          >

            <div>

              <div

                className="

                  flex

                  items-center

                  gap-2

                "

              >

                <CalendarDays

                  className="

                    h-5

                    w-5

                    text-[#C9A227]

                  "

                />



                <h2

                  className="

                    font-serif

                    text-xl

                    font-semibold

                    text-[#111]

                  "

                >

                  Calendário

                </h2>

              </div>



              <p

                className="

                  mt-1

                  text-xs

                  text-black/40

                "

              >

                {isMobile

                  ? "Toque em um horário para criar um atendimento."

                  : "Clique em um horário para criar um novo atendimento."}

              </p>

            </div>



                        <div
              className="
                flex
                w-full
                flex-col
                gap-2
                sm:flex-row
                md:w-auto
              "
            >

            <button
              type="button"
              onClick={
                handleNewBlock
              }
              className="
                flex
                min-h-11
                w-full
                items-center
                justify-center
                gap-2
                rounded-xl
                border
                border-black/15
                bg-white
                px-5
                text-sm
                font-semibold
                text-[#111]
                transition-all
                hover:bg-black/[0.03]
                md:w-auto
              "
            >
              <Ban
                className="
                  h-4
                  w-4
                "
              />
              Bloquear horário
            </button>

            <button

              type="button"

              onClick={

                handleNewAppointment

              }


              className="

                flex

                min-h-11

                w-full

                items-center

                justify-center

                gap-2

                rounded-xl

                bg-[#C9A227]

                px-5

                text-sm

                font-semibold

                text-black

                transition-all



                hover:bg-[#E0C56E]



                md:w-auto

              "

            >

              <Plus

                className="

                  h-4

                  w-4

                "

              />



                            Novo agendamento

            </button>

            </div>


          </div>



          {/* ================================================

              CONTROLES MOBILE

          ================================================= */}



          {isMobile && (

            <div

              className="

                mt-4

                border-t

                border-black/[0.06]

                pt-4

              "

            >

              {/* NAVEGAÇÃO */}



              <div

                className="

                  grid

                  grid-cols-[44px_1fr_44px]

                  items-center

                  gap-2

                "

              >

                <button

                  type="button"

                  onClick={

                    goPrevious

                  }

                  aria-label="Período anterior"

                  className="

                    flex

                    h-11

                    w-11

                    items-center

                    justify-center

                    rounded-xl

                    border

                    border-black/10

                    text-lg

                    text-black/55



                    active:bg-black/[0.04]

                  "

                >

                  ‹

                </button>



                <button

                  type="button"

                  onClick={

                    goToday

                  }

                  className="

                    h-11

                    rounded-xl

                    border

                    border-black/10

                    px-4

                    text-xs

                    font-semibold

                    text-[#111]



                    active:bg-black/[0.04]

                  "

                >

                  Hoje

                </button>



                <button

                  type="button"

                  onClick={

                    goNext

                  }

                  aria-label="Próximo período"

                  className="

                    flex

                    h-11

                    w-11

                    items-center

                    justify-center

                    rounded-xl

                    border

                    border-black/10

                    text-lg

                    text-black/55



                    active:bg-black/[0.04]

                  "

                >

                  ›

                </button>

              </div>



              {/* VIEWS */}



              <div

                className="

                  mt-3

                  grid

                  grid-cols-2

                  rounded-xl

                  bg-[#F5F5F3]

                  p-1

                "

              >

                <button

                  type="button"

                  onClick={() =>

                    changeMobileView(

                      "dayGridMonth"

                    )

                  }

                  className="

                    min-h-10

                    rounded-lg

                    text-xs

                    font-semibold

                    text-black/50



                    active:bg-white

                  "

                >

                  Mês

                </button>



                <button

                  type="button"

                  onClick={() =>

                    changeMobileView(

                      "timeGridDay"

                    )

                  }

                  className="

                    min-h-10

                    rounded-lg

                    bg-[#111]

                    text-xs

                    font-semibold

                    text-white

                  "

                >

                  Dia

                </button>

              </div>

            </div>

          )}

        </div>



        {/* ==================================================

            CALENDÁRIO

        =================================================== */}



        <div

          className="

            relative

            p-2



            sm:p-4

            md:p-5

          "

        >

          {/* LOADING */}



          {loading && (

            <div

              className="

                absolute

                inset-0

                z-20

                flex

                min-h-[400px]

                items-center

                justify-center

                bg-white/80

                backdrop-blur-[2px]

              "

            >

              <div

                className="

                  flex

                  items-center

                  gap-2

                  text-sm

                  text-black/50

                "

              >

                <Loader2

                  className="

                    h-4

                    w-4

                    animate-spin

                    text-[#C9A227]

                  "

                />



                Carregando agenda...

              </div>

            </div>

          )}



          <div

            className="

              arrasou-calendar

              arrasou-calendar-mobile

              w-full

              min-w-0

            "

          >

            <FullCalendar

              ref={

                calendarRef

              }



              plugins={[

                classicThemePlugin,

                dayGridPlugin,

                timeGridPlugin,

                interactionPlugin,

              ]}



              /*

               * Começamos com Semana.

               *

               * ResizeObserver troca para Dia

               * assim que identifica mobile.

               */

              initialView="timeGridWeek"



              locale="pt-br"



              timeZone="America/Sao_Paulo"



              firstDay={1}



              height="auto"



              nowIndicator



              selectable



              allDaySlot={

                false

              }



              slotMinTime="08:00:00"



              slotMaxTime="21:00:00"



              slotDuration="00:30:00"

              /*
               * FullCalendar v7 gera classes minificadas,
               * então a altura do slot vem por opção,
               * e não pelo CSS .fc-timegrid-slot.
               */
              slotMinHeight={
                isMobile
                  ? 31
                  : 46
              }

              /*
               * Atendimentos simultâneos ficam lado a lado,
               * sem um card cobrir o outro.
               */
              slotEventOverlap={
                false
              }

              /*
               * Até 30 min (46px) o card não comporta
               * 4 linhas: usa o layout compacto.
               */
              eventShortHeight={
                50
              }



              /*

               * Em mobile usamos controles

               * próprios para economizar espaço.

               */

              headerToolbar={

                isMobile

                  ? false

                  : {

                      left:

                        "prev,next today",



                      center:

                        "title",



                      right:

                        "dayGridMonth,timeGridWeek,timeGridDay",

                    }

              }



              buttons={{

                today: {

                  text:

                    "Hoje",

                },



                dayGridMonth: {

                  text:

                    "Mês",

                },



                timeGridWeek: {

                  text:

                    "Semana",

                },



                timeGridDay: {

                  text:

                    "Dia",

                },

              }}



                            events={

                calendarEvents

              }



              dateClick={

                handleDateClick

              }



              eventClick={

                handleEventClick

              }



              eventDidMount={

                handleEventDidMount

              }



              eventTimeFormat={{

                hour:

                  "2-digit",



                minute:

                  "2-digit",



                hour12:

                  false,

              }}



              slotHeaderFormat={{

                hour:

                  "2-digit",



                minute:

                  "2-digit",



                hour12:

                  false,

              }}



              dayHeaderFormat={

                isMobile

                  ? {

                      weekday:

                        "long",



                      day:

                        "2-digit",



                      month:

                        "short",

                    }

                  : {

                      weekday:

                        "short",



                      day:

                        "2-digit",

                    }

              }



              /*

               * Espaço suficiente para tocar

               * em horários no celular.

               */

              eventMinHeight={

                isMobile

                  ? 42

                  : 20

              }



              /*

               * Conteúdo personalizado.

               */

              eventContent={(

                info

              ) => {

                                const props =

                  info

                    .event

                    .extendedProps;

                if (
                  props.kind ===
                  "block"
                ) {
                  return (
                    <BlockEventContent
                      professionalName={
                        String(
                          props.professionalName
                        )
                      }
                      reason={
                        (props.reason as string | null) ??
                        null
                      }
                      showProfessional={
                        currentUserRole ===
                          "admin" ||
                        isReceptionist
                      }
                      compact={
                        isMobile ||
                        info.isShort
                      }
                    />
                  );
                }




                if (

                  isMobile

                ) {

                  return (

                    <div

                      className="

                        h-full

                        min-w-0

                        overflow-hidden

                        px-2

                        py-1.5

                      "

                    >

                      <div

                        className="

                          flex

                          min-w-0

                          items-center

                          gap-2

                        "

                      >

                        <span

                          className="

                            shrink-0

                            text-[11px]

                            font-bold
                            text-[#111111]

                          "

                        >

                          {

                            info.timeText

                          }

                        </span>



                        <span

                          className="

                            min-w-0

                            truncate

                            text-[12px]

                            font-bold
                            text-[#111111]

                          "

                        >

                          {

                            props.clientName

                          }

                        </span>

                        <DepositBadge
                          amount={
                            props.depositAmount
                          }
                        />

                      </div>



                      <p

                        className="

                          mt-0.5

                          truncate

                          text-[11px]

                          font-bold
                          text-[#111111]

                        "

                      >

                        {

                          props.serviceName

                        }



                        {(currentUserRole ===

                          "admin" || isReceptionist) &&

                          ` • ${props.professionalName}`}

                      </p>



                      {props.status ===

                        "canceled" && (

                        <p

                          className="

                            mt-0.5

                            truncate

                            text-[10px]

                            font-bold
                            text-[#111111]

                            uppercase

                            tracking-wide

                          "

                        >

                          Cancelado

                        </p>

                      )}



                      {props.status ===

                        "no_show" && (

                        <p

                          className="

                            mt-0.5

                            truncate

                            text-[10px]

                            font-bold
                            text-[#111111]

                            uppercase

                            tracking-wide

                          "

                        >

                          Faltou

                        </p>

                      )}

                    </div>

                  );

                }



                /*
                 * Atendimentos curtos (ex.: 20 min):
                 * horário e cliente em uma linha só.
                 */
                if (
                  info.isShort
                ) {
                  return (
                    <div
                      className="
                        flex
                        h-full
                        min-w-0
                        items-center
                        gap-1
                        overflow-hidden
                        px-1
                      "
                    >
                      <span
                        className="
                          shrink-0
                          text-[11px]
                          font-bold
                          text-[#111111]
                        "
                      >
                        {
                          info.timeText
                        }
                      </span>

                      <span
                        className="
                          min-w-0
                          truncate
                          text-[12px]
                          font-bold
                          text-[#111111]
                        "
                      >
                        {
                          props.clientName
                        }
                      </span>

                      <DepositBadge
                        amount={
                          props.depositAmount
                        }
                      />
                    </div>
                  );
                }

                return (

                  <div

                    className="

                      h-full

                      min-w-0

                      overflow-hidden

                      px-1

                      py-0.5

                    "

                  >

                    <p

                      className="

                        truncate

                        leading-tight

                        text-[11px]

                        font-bold
                        text-[#111111]

                      "

                    >

                      {

                        info.timeText

                      }

                    </p>



                    <div
                      className="
                        flex
                        min-w-0
                        items-center
                        gap-1
                      "
                    >
                      <p

                        className="

                          min-w-0

                          truncate

                          leading-tight

                          text-[12px]

                          font-bold
                          text-[#111111]

                        "

                      >

                        {

                          props.clientName

                        }

                      </p>

                      <DepositBadge
                        amount={
                          props.depositAmount
                        }
                      />
                    </div>



                    <p

                      className="

                        truncate

                        leading-tight

                        text-[11px]

                        font-bold
                        text-[#111111]

                      "

                    >

                      {

                        props.serviceName

                      }

                    </p>



                    {(currentUserRole ===

                      "admin" || isReceptionist) && (

                      <p

                        className="

                          truncate

                        leading-tight

                          text-[10px]

                          font-bold
                          text-[#111111]

                        "

                      >

                        {

                          props.professionalName

                        }

                      </p>

                    )}



                    {props.status ===

                      "canceled" && (

                      <p

                        className="

                          mt-0.5

                          truncate

                        leading-tight

                          text-[10px]

                          font-bold
                            text-[#111111]

                          uppercase

                          tracking-wide

                        "

                      >

                        Cancelado

                      </p>

                    )}



                    {props.status ===

                      "no_show" && (

                      <p

                        className="

                          mt-0.5

                          truncate

                        leading-tight

                          text-[10px]

                          font-bold
                            text-[#111111]

                          uppercase

                          tracking-wide

                        "

                      >

                        Faltou

                      </p>

                    )}

                  </div>

                );

              }}

            />

          </div>

        </div>

      </div>



      {/* =====================================================

          NOVO AGENDAMENTO

      ====================================================== */}



      <ScheduleBlockModal



        open={blockModalOpen}



        block={selectedBlock}



        initialDate={null}



        currentUserRole={currentUserRole}



        isReceptionist={isReceptionist}



        onClose={handleCloseBlockModal}



        onChanged={loadBlocks}



      />





      <NewAppointmentModal

        open={

          newAppointmentOpen

        }



        selectedDate={

          selectedDate

        }



        currentUserRole={

          currentUserRole

        }

        isReceptionist={isReceptionist}



        onClose={

          handleCloseNewAppointment

        }



        onCreated={

          async () => {

            handleCloseNewAppointment();



            await loadAppointments();

          }

        }

      />



      {/* =====================================================

          DETALHES

      ====================================================== */}



      <AppointmentDetailsModal

        isReceptionist={isReceptionist}

        canManageDeposit={
          currentUserRole === "admin" ||
          isReceptionist
        }

        open={

          appointmentDetailsOpen

        }



        appointmentId={

          selectedAppointmentId

        }



        onClose={

          handleCloseDetails

        }



        onUpdated={

          async () => {

            await loadAppointments();

          }

        }

      />

    </>

  );

}



/* ============================================================

   CORES

============================================================ */



/*

 * Hierarquia visual da agenda:

 *

 * 1. Cancelado / falta / concluído

 *    sempre têm prioridade.

 *

 * 2. Agendado e confirmado são diferenciados

 *    pela profissional.

 *

 * Isso permite identificar rapidamente:

 *

 * THAYS       → azul

 * MANICURE    → roxo

 * CANCELADO   → vermelho

 * FALTOU      → amarelo

 * CONCLUÍDO   → verde

 */

function getAppointmentColors(

  status:

    AppointmentStatus,

  professionalName:

    string

) {

  /*

   * ==========================================================

   * STATUS OPERACIONAIS

   * ==========================================================

   */



  if (

    status ===

    "canceled"

  ) {

    return {

      backgroundColor:

        "#FEE2E2",



      borderColor:

        "#DC2626",



      textColor:

        "#111111",

    };

  }



  if (

    status ===

    "no_show"

  ) {

    return {

      backgroundColor:

        "#FEF3C7",



      borderColor:

        "#D97706",



      textColor:

        "#111111",

    };

  }



  if (

    status ===

    "completed"

  ) {

    return {

      backgroundColor:

        "#DCFCE7",



      borderColor:

        "#16A34A",



      textColor:

        "#111111",

    };

  }



  /*

   * ==========================================================

   * AGENDAMENTOS ATIVOS

   *

   * scheduled / confirmed

   * ==========================================================

   */



  const normalizedProfessionalName =

    professionalName

      .normalize("NFD")

      .replace(

        /[\u0300-\u036f]/g,

        ""

      )

      .trim()

      .toLowerCase();



  /*

   * MANICURE

   */

  if (

    normalizedProfessionalName.includes(

      "larissa"

    )

  ) {

    return {

      backgroundColor:

        "#EDE9FE",



      borderColor:

        "#7C3AED",



      textColor:

        "#111111",

    };

  }



  /*

   * THAYS / SOBRANCELHAS

   */

  if (

    normalizedProfessionalName.includes(

      "thays"

    )

  ) {

    return {

      backgroundColor:

        "#DBEAFE",



      borderColor:

        "#2563EB",



      textColor:

        "#111111",

    };

  }



  /*

   * ==========================================================

   * FALLBACK

   *

   * Caso outra profissional seja criada

   * e ainda não tenha cor definida.

   * ==========================================================

   */



  return {

    backgroundColor:

      "#F4EAC8",



    borderColor:

      "#C9A227",



    textColor:

      "#111111",

  };

}


/* ============================================================
   SELO DE SINAL

   Aparece ao lado do nome da cliente quando ela pagou
   sinal, para quem for cobrar saber o valor já recebido.
============================================================ */

function DepositBadge({
  amount,
}: {
  amount: number | null;
}) {
  if (
    amount == null
  ) {
    return null;
  }

  const fullValue =
    new Intl.NumberFormat(
      "pt-BR",
      {
        style: "currency",
        currency: "BRL",
      }
    ).format(amount);

  const shortValue =
    Number.isInteger(amount)
      ? `R$ ${amount}`
      : fullValue;

  return (
    <span
      title={`Sinal pago: ${fullValue}`}
      className="
        shrink-0
        rounded
        bg-[#C9A227]
        px-1
        text-[9px]
        font-bold
        leading-[14px]
        text-[#111111]
      "
    >
      $ {shortValue}
    </span>
  );
}


/* ============================================================

   CARD DE BLOQUEIO

============================================================ */

function BlockEventContent({
  professionalName,
  reason,
  showProfessional,
  compact,
}: {
  professionalName: string;
  reason: string | null;
  showProfessional: boolean;
  compact: boolean;
}) {
  const subtitle = [
    showProfessional ? professionalName : null,
    reason,
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div
      title={`Bloqueado${subtitle ? ` • ${subtitle}` : ""}`}
      className="h-full min-w-0 overflow-hidden px-1.5 py-1 leading-tight"
      style={{
        backgroundImage:
          "repeating-linear-gradient(135deg, transparent 0 6px, rgba(0,0,0,0.05) 6px 12px)",
      }}
    >
      <p className="flex min-w-0 items-center gap-1 text-[11px] font-bold uppercase tracking-wide">
        <Ban className="h-3 w-3 shrink-0" />
        <span className="truncate">
          Bloqueado
        </span>
      </p>

      {!compact && subtitle && (
        <p className="mt-0.5 truncate text-[11px]">
          {subtitle}
        </p>
      )}
    </div>
  );
}


/* ============================================================

   BLOQUEIOS: CONSULTA

============================================================ */

async function fetchScheduleBlocks(
  supabase: ReturnType<typeof createClient>
): Promise<ScheduleBlock[]> {
  const since =
    new Date(
      Date.now() -
        BLOCKS_LOOKBACK_DAYS *
          86_400_000
    ).toISOString();

  const {
    data,
    error,
  } =
    await supabase
      .from(
        "schedule_blocks"
      )
      .select(`
        id,
        professional_id,
        start_at,
        end_at,
        reason,

        professionals (
          display_name
        )
      `)
      .gte(
        "end_at",
        since
      )
      .order(
        "start_at",
        {
          ascending:
            true,
        }
      );

  if (error) {
    /*
     * Não derruba a agenda: sem a tabela
     * (migration não rodada) só não há bloqueios.
     */
    console.error(
      "Erro ao carregar bloqueios:",
      error
    );

    return [];
  }

  type BlockRow = {
    id: string;
    professional_id: string;
    start_at: string;
    end_at: string;
    reason: string | null;
    professionals:
      | { display_name: string }
      | { display_name: string }[]
      | null;
  };

  return (
      (data ?? []) as unknown as BlockRow[]
    ).map(
      (row) => ({
        id: row.id,
        professionalId:
          row.professional_id,
        professionalName:
          getRelation(
            row.professionals
          )?.display_name ??
          "Profissional",
        startAt:
          row.start_at,
        endAt:
          row.end_at,
        reason:
          row.reason,
      })
    );
}
