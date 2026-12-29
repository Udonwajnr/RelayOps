import { BlockList, isIP } from 'node:net';

function blockList(family, ranges) {
  const list = new BlockList();
  for (const range of ranges) {
    const [address, prefix] = range.split('/');
    list.addSubnet(address, Number(prefix), family);
  }
  return list;
}

// Everything the IANA registry marks as not globally reachable.
const BLOCKED_IPV4 = blockList('ipv4', [
  '0.0.0.0/8', // this network
  '10.0.0.0/8', // private
  '100.64.0.0/10', // carrier-grade NAT
  '127.0.0.0/8', // loopback
  '169.254.0.0/16', // link-local, including cloud metadata
  '172.16.0.0/12', // private
  '192.0.0.0/24', // protocol assignments
  '192.0.2.0/24', // documentation
  '192.88.99.0/24', // 6to4 relay
  '192.168.0.0/16', // private
  '198.18.0.0/15', // benchmarking
  '198.51.100.0/24', // documentation
  '203.0.113.0/24', // documentation
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved and broadcast
]);

// IPv6 is an allowlist: only global unicast. This excludes loopback, unique
// local, link-local, IPv4-mapped and NAT64 addresses without naming them.
const GLOBAL_IPV6 = blockList('ipv6', ['2000::/3']);
const BLOCKED_IPV6 = blockList('ipv6', [
  '2001::/23', // protocol assignments, including Teredo
  '2001:db8::/32', // documentation
  '2002::/16', // 6to4, which embeds IPv4 addresses
  '3fff::/20', // documentation
]);

export function isPublicAddress(address) {
  switch (isIP(address)) {
    case 4:
      return !BLOCKED_IPV4.check(address, 'ipv4');
    case 6:
      return GLOBAL_IPV6.check(address, 'ipv6') && !BLOCKED_IPV6.check(address, 'ipv6');
    default:
      return false;
  }
}
