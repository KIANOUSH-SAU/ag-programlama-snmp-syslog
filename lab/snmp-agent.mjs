import snmp from "net-snmp";

const address = "127.0.0.1";
const port = 1161;
const deviceName = "ag-programlama-lab";

const agent = snmp.createAgent(
  {
    address,
    port,
    accessControlModelType: snmp.AccessControlModelType.Simple,
  },
  (error) => {
    if (error) console.error(`SNMP ajanı: ${error.message}`);
  },
);

agent.getAuthorizer().addCommunity(deviceName);

const mib = agent.getMib();
mib.registerProvider({
  name: "sysName",
  type: snmp.MibProviderType.Scalar,
  oid: "1.3.6.1.2.1.1.5",
  scalarType: snmp.ObjectType.OctetString,
  maxAccess: snmp.MaxAccess["read-only"],
});
mib.setScalarValue("sysName", deviceName);

mib.registerProvider({
  name: "sysUpTime",
  type: snmp.MibProviderType.Scalar,
  oid: "1.3.6.1.2.1.1.3",
  scalarType: snmp.ObjectType.TimeTicks,
  maxAccess: snmp.MaxAccess["read-only"],
  handler(request) {
    const ticks = Math.floor(performance.now() / 10) % (2 ** 32);
    mib.setScalarValue("sysUpTime", ticks);
    request.done();
  },
});
mib.setScalarValue("sysUpTime", 0);
