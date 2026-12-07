/**
 * Product head label (DLSProduct): the brand logo and «марка модель» of the
 * product's car, above the title. The «Підходить / Не підходить на ваше авто»
 * pill, «Змінити авто» and its Марка→Модель picker are removed (owner 07.12,
 * departure from the export) — the label is the same whether or not a car is
 * selected.
 */
export function ProductCarFit({
  brandLogo,
  donorLabel,
}: {
  brandLogo: string | null
  donorLabel: string
}) {
  return (
    <div className="dls-pd-fit">
      <span className="dls-pd-fit__chip">
        {brandLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brandLogo} alt="" className="dls-pd-fit__logo" />
        ) : null}
        <span className="dls-pd-fit__donor">{donorLabel}</span>
      </span>
    </div>
  )
}
