import rdcaLogo from "../../assets/Rewa_District_Cycyling_Association.jpeg";
import mpcaLogo from "../../assets/logo-mpca.jpg";
import "./associationMarks.css";

const ASSOCIATIONS = [
  { acronym: "RDCA", name: "Rewa District Cycling Association", logo: rdcaLogo },
  { acronym: "MPCA", name: "Madhya Pradesh Cycling Association", logo: mpcaLogo },
];

export function AssociationMarks({ compact = false, className = "" }) {
  return (
    <div className={`association-marks ${compact ? "association-marks--compact" : ""} ${className}`} role="group" aria-label="Event associations">
      {ASSOCIATIONS.map((association) => (
        <div key={association.acronym} className="association-mark" title={association.name}>
          <span className="association-mark-logo"><img src={association.logo} alt={`${association.name} (${association.acronym}) logo`} width="48" height="48" loading="lazy" /></span>
          <span className="association-mark-label">{compact ? association.acronym : association.name}</span>
        </div>
      ))}
    </div>
  );
}
