# DigitalfixFrontend

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.24.

## Tiempo real y casos borde (EP5)

- **Panel en vivo** (`core/http/en-vivo.service.ts`): una sola conexion Server-Sent
  Events al BFF (`GET /api/stream/panel`), abierta con `fetch` para mandar el token en
  `Authorization` (nunca en la URL). Reconecta sola con espera creciente.
  - Panel (ADMIN, SUPERVISOR): operacion en tiempo real con lo que paso en la ultima
    hora, eventos por minuto, ordenes por reasignar con su motivo, alertas de SLA y
    feed de movimientos (`features/dashboard/panel-en-vivo`).
  - Ordenes y detalle: se actualizan solos cuando alguien mas cambia una orden.
  - Cliente: aviso en pantalla cuando cambia el estado de una de sus ordenes.
- **El tecnico no puede seguir**: boton "No puedo seguir" (motivo obligatorio) en Mis
  ordenes y en el detalle. La orden queda *Por reasignar* y sale de su lista.
- **Reasignar en transito**: el supervisor reasigna con la orden asignada, en camino o
  por reasignar.
- **El cliente cancela** su orden mientras nadie va en camino.
- **Concurrencia**: cada cambio manda la `version` que se tenia en pantalla; si otra
  persona la cambio, se avisa y se recarga la orden en vez de pisar su cambio.
- **Notificaciones**: alertas de SLA (activas y resueltas).
- **Mensajeria** (`/admin/mensajeria`, solo ADMIN): Kafka (brokers, topicos con
  particiones, replicas, ISR, offsets y configuracion; crear, cambiar retencion,
  aumentar particiones y borrar; consumer groups con su lag y reprocesar o saltar
  pendientes) y RabbitMQ (colas, DLQ, ver, reprocesar y vaciar mensajes muertos).

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
